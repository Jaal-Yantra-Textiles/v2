import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
  transform,
  when,
} from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import type { RemoteQueryFunction, UpdateInventoryLevelInput } from "@medusajs/types"
import { acquireLockStep, releaseLockStep, updateInventoryLevelsWorkflow } from "@medusajs/medusa/core-flows"
import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { TASKS_MODULE } from "../../modules/tasks"
import inventoryOrdersTasks from "../../links/inventory-orders-tasks"
import { resolveExistingLevelsStep } from "./partner-complete-inventory-order"
import { updateInventoryOrderWorkflow } from "./update-inventory-order"
import { BILL_LOCK, purchaseBillLockKey } from "./purchase-bill"
import { putPurchaseBackOnBill, releaseBill, takePurchaseOffBill, type PurchaseBillCut } from "../../lib/purchase-cancel-bill"
import { resolveInventoryOrderDestination } from "./lib/order-destination"
import {
  assertCancellable,
  buildReversalLevels,
  computeStockReversalUpdates,
  selectOpenTaskIds,
  type DeliveredLine,
} from "./lib/cancel-helpers"

export type CancelInventoryOrderInput = {
  orderId: string
  /** Free-text reason, persisted to the typed `cancellation_reason` column. */
  reason?: string | null
  /** Actor id (admin user / partner) persisted to `cancelled_by`. */
  cancelledBy?: string | null
  /** Optional explicit reversal location; otherwise resolved off the order. */
  stockLocationId?: string | null
}

/**
 * A producer's purchase shares its locks with "create a bill", "accept an
 * estimate with fabric" and "pay": a cancel never runs half way through one of
 * them, and a second tap waits and then finds it cancelled. Our own orders
 * have no buyer and take no lock.
 */
export const cancelLockKeysStep = createStep(
  "cancel-inventory-order-lock-keys",
  async (input: CancelInventoryOrderInput, { container }) => {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "inventory_orders",
      filters: { id: input.orderId },
      fields: ["id", "buyer_partner_id", "bill.id"],
    })
    const o = data?.[0]
    if (!o?.buyer_partner_id) return new StepResponse({ keys: [] as string[] })
    const keys = [`purchase-bill-create:${o.buyer_partner_id}`, ...(o.bill?.id ? [purchaseBillLockKey(o.bill.id)] : [])]
    return new StepResponse({ keys })
  }
)

/** An unpaid purchase comes off its bill (or closes it). Undone when the cancel fails further on. */
export const takePurchaseOffBillStep = createStep(
  "take-cancelled-purchase-off-bill",
  async (input: CancelInventoryOrderInput, { container }) => {
    const cut = await takePurchaseOffBill(container, {
      order_id: input.orderId,
      reason: input.reason ?? null,
      by: input.cancelledBy ?? null,
    })
    return new StepResponse(cut, cut)
  },
  async (cut: PurchaseBillCut | null | undefined, { container }) => {
    if (cut) await putPurchaseBackOnBill(container, cut)
  }
)

/** Last, once the purchase reads Cancelled: what is left on the bill may be paid for already. */
export const releaseRestOfBillStep = createStep(
  "release-rest-of-cancelled-purchase-bill",
  async (input: { cut: PurchaseBillCut | null }, { container }) => {
    if (input.cut && !input.cut.closed) await releaseBill(container, input.cut.bill_id)
    return new StepResponse(true)
  }
)

/**
 * Load the order for cancellation: guard existence (a real array check — not the
 * broken truthy-array check the delete path had, #778 H11) and the cancel
 * transition, and surface the delivered lines + destination location needed to
 * reverse posted stock.
 */
export const loadOrderForCancelStep = createStep(
  "load-inventory-order-for-cancel",
  async (input: CancelInventoryOrderInput, { container }) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY) as Omit<RemoteQueryFunction, symbol>
    const { data } = await query.graph({
      entity: "inventory_orders",
      filters: { id: input.orderId },
      fields: [
        "id",
        "status",
        "metadata",
        "orderlines.id",
        // #1613 — the TYPED receipt record, read alongside the metadata blob so
        // a cancel reverses everything that was posted, not just the last
        // partner submission.
        "orderlines.line_fulfillments.quantity_delta",
        "orderlines.inventory_items.id",
        "orderlines.inventory_items.stock_locations.id",
        "stock_locations.id",
      ],
    })

    const order = data?.[0] as any
    if (!order) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `Inventory order ${input.orderId} not found`
      )
    }
    assertCancellable(order.status)

    const deliveredLines = (order.metadata?.partner_delivered_lines || []) as DeliveredLine[]
    // #2286 — reverse stock from where it was POSTED: the flagged destination,
    // not `stock_locations[0]` (which can be the supplier's warehouse).
    const flaggedDestination = await resolveInventoryOrderDestination(container, order.id)
    const destLocationId =
      input.stockLocationId ||
      flaggedDestination ||
      order.to_stock_location_id ||
      order.stock_location_id ||
      order.destination_stock_location_id ||
      order.stock_locations?.[0]?.id ||
      null

    return new StepResponse({
      order,
      orderlines: order.orderlines || [],
      deliveredLines,
      destLocationId,
    })
  }
)

/**
 * Cancel every still-open task linked to the order (leaves completed/cancelled
 * tasks untouched). Best-effort: a task-cleanup failure must not block the
 * cancellation itself.
 */
export const cancelOpenInventoryOrderTasksStep = createStep(
  "cancel-open-inventory-order-tasks",
  async (input: { orderId: string }, { container }) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY) as Omit<RemoteQueryFunction, symbol>
    const taskService: any = container.resolve(TASKS_MODULE)

    let openTaskIds: string[] = []
    try {
      const { data } = await query.graph({
        entity: inventoryOrdersTasks.entryPoint,
        filters: { inventory_orders_id: input.orderId },
        fields: ["task.id", "task.status"],
      })
      const tasks = (data || []).map((row: any) => row.task)
      openTaskIds = selectOpenTaskIds(tasks)
      if (openTaskIds.length > 0) {
        await taskService.updateTasks(
          openTaskIds.map((id) => ({ id, status: "cancelled" }))
        )
      }
    } catch {
      /* best-effort — never block the cancellation on task cleanup */
    }

    return new StepResponse({ cancelledTaskIds: openTaskIds })
  }
)

/**
 * Cancel an inventory order (#778 C2/C4): reverse any stock prior deliveries
 * posted, cancel open tasks, flip the status to Cancelled (stamping the
 * cancellation audit columns), and — via the reused update workflow — emit the
 * status-changed event and mirror the cancel onto the unified core order.
 */
export const cancelInventoryOrderWorkflow = createWorkflow(
  {
    name: "cancel-inventory-order",
    store: true,
  },
  (input: CancelInventoryOrderInput) => {
    const locks = cancelLockKeysStep(input)
    when("cancel-inventory-order-lock", { locks }, ({ locks }) => locks.keys.length > 0).then(() => {
      acquireLockStep({ key: locks.keys, ...BILL_LOCK })
    })
    const loaded = loadOrderForCancelStep(input)
    const cut = takePurchaseOffBillStep(input)

    // Resolve which (item, location, qty) levels need reversing, then look up
    // the existing levels so we know their ids + current quantities.
    const reversalLevels = transform({ loaded }, ({ loaded }) =>
      buildReversalLevels(loaded.orderlines, loaded.deliveredLines, loaded.destLocationId)
    )
    const levelsForLookup = transform({ reversalLevels }, ({ reversalLevels }) =>
      (reversalLevels as any[]).map((r) => ({
        location_id: r.location_id,
        inventory_item_id: r.inventory_item_id,
        stocked_quantity: r.quantity,
      }))
    )
    const resolved = resolveExistingLevelsStep({ levels: levelsForLookup as any }) as any
    const existing = transform({ resolved }, ({ resolved }) => resolved?.existing || [])

    const updates = transform(
      { reversalLevels, existing },
      ({ reversalLevels, existing }) =>
        computeStockReversalUpdates(reversalLevels as any[], existing as any[])
    )
    const hasUpdates = transform({ updates }, ({ updates }) => Array.isArray(updates) && (updates as any[]).length > 0)

    when(hasUpdates, (b) => Boolean(b)).then(() => {
      updateInventoryLevelsWorkflow.runAsStep({
        input: { updates: updates as unknown as UpdateInventoryLevelInput[] },
      })
    })

    cancelOpenInventoryOrderTasksStep({ orderId: input.orderId })

    // Flip status + stamp audit columns, reusing the update workflow so the
    // status-changed event (#771) and unified-order mirror (Cancelled→canceled)
    // fire for free.
    const updateInput = transform({ input }, ({ input }) => ({
      id: input.orderId,
      update: {
        status: "Cancelled" as const,
        cancelled_at: new Date(),
        cancellation_reason: input.reason ?? null,
        cancelled_by: input.cancelledBy ?? null,
        // #780 H7c — release the partner-assignment claim. Without this a
        // cancelled order could never be sent to a partner again.
        partner_assignment_id: null,
      },
    }))
    updateInventoryOrderWorkflow.runAsStep({ input: updateInput })
    releaseRestOfBillStep({ cut })
    when("cancel-inventory-order-unlock", { locks }, ({ locks }) => locks.keys.length > 0).then(() => {
      releaseLockStep({ key: locks.keys })
    })

    return new WorkflowResponse(transform({ loaded, updates, cut }, ({ loaded, updates, cut }) => ({
      success: true,
      orderId: loaded.order.id,
      reversedLevels: (updates as any[]).length,
      /** What the cancel did to the producer's unpaid bill, if it was on one. */
      bill: cut ? { id: cut.bill_id, closed: cut.closed, credited: cut.credited } : null,
    })))
  }
)
