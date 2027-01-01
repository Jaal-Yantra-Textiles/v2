import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import type { IEventBusModuleService } from "@medusajs/types"
import { FULLFILLED_ORDERS_MODULE } from "../../modules/fullfilled_orders"
import type { TrackingResult } from "../../modules/shipping-providers/provider-interface"
import { updateInventoryOrderWorkflow } from "./update-inventory-order"
import {
  appendTrackingEvents,
  trackingEventRecords,
  resolveOrderStatusUpdate,
  shipmentStatusFromTracking,
  shouldAdvanceShipmentStatus,
  type InventoryShipmentStatus,
} from "./lib/shipment-tracking"
import { shouldAutoReceiveTransfer } from "../inventory-transfers/lib/material-transfer-courier"
import { receiveMaterialTransfer } from "../inventory-transfers/material-transfer"
import { jytMaterialLineOfTransfer, receiveJytMaterial } from "../../lib/jyt-materials"
import { isIndiaPost, parcelNumberSpellings, sameParcelNumber } from "../../lib/carrier-name"
import { noteReportedDelivery } from "../../lib/india-post/reported-delivery"

/**
 * Shipment-level counterpart of the order status-changed event (#888). Fired
 * only on a real shipment status transition (webhook retries are deduped by
 * the forward-only guard), so visual flows can notify partners about pickup /
 * transit milestones without listening to raw carrier payloads.
 */
export const INVENTORY_SHIPMENT_STATUS_CHANGED_EVENT =
  "inventory_orders.inventory-shipment.status-changed"

export type SyncInventoryShipmentTrackingInput = {
  /** Normalized carrier push (from `normalizeShiprocketWebhook` or a future carrier). */
  tracking: Pick<
    TrackingResult,
    "carrier" | "awb" | "current_status" | "current_status_code" | "estimated_delivery"
  > & { raw?: any; events?: TrackingResult["events"] }
  /**
   * A delivery the courier pushed and its tracking has not confirmed (India
   * Post). Written on the history and marked for the hourly lookup; the status
   * does not move.
   */
  unconfirmed?: boolean
}

export type SyncInventoryShipmentTrackingResult = {
  matched: boolean
  shipment_id?: string
  previous_shipment_status?: string
  shipment_status?: string
  shipment_status_changed?: boolean
  order_id?: string
  previous_order_status?: string
  order_status?: string
  order_status_changed?: boolean
  /** A material transfer counted in by this Delivered scan (opt-in at booking). */
  auto_received_transfer_id?: string
}

/**
 * Move the status only from what it still is: two pushes at once (or a push
 * beside a cancel) must not put a delivered parcel back on the road, and only
 * the one that moved it announces it.
 */
async function moveShipmentStatus(container: MedusaContainer, shipment: any, mapped: any, expected: Date | null) {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  let previousStatus = String(shipment.status || "created")
  for (let attempt = 0; attempt < 5; attempt++) {
    const advance = shouldAdvanceShipmentStatus(previousStatus, mapped)
    const nextStatus: string = advance ? (mapped as InventoryShipmentStatus) : previousStatus
    const { rows } = await pg.raw(
      `update inventory_shipment
          set status = ?::text, updated_at = now(),
              delivered_at = case when ?::boolean then coalesce(delivered_at, now()) else delivered_at end,
              expected_delivery_at = coalesce(?::timestamptz, expected_delivery_at)
        where id = ? and status = ?::text returning id`,
      [nextStatus, advance && nextStatus === "delivered", expected, shipment.id, previousStatus]
    )
    if (rows.length) return { previousStatus, nextStatus, advance }
    const now = await pg.raw(`select status from inventory_shipment where id = ?`, [shipment.id])
    previousStatus = String(now.rows[0]?.status ?? previousStatus)
  }
  return { previousStatus, nextStatus: previousStatus, advance: false }
}

/**
 * Apply one carrier tracking push to the matching `inventory_shipment` row and
 * — when the goods actually moved — to its inventory order (#888, Default
 * behavior: status automation only; stock receipt stays manual).
 *
 * Flow: find shipment by AWB → append the event to `metadata.tracking_events`
 * (always, even when the status doesn't move — that history is how we confirm
 * Shiprocket's under-documented status ids) → advance the shipment status
 * behind the forward-only guard → emit the shipment status-changed event →
 * recompute the order status across ALL the order's shipments and route any
 * change through `updateInventoryOrderWorkflow`, so the existing
 * `inventory-order.status-changed` event (partner WhatsApp flow #771, activity
 * log, unified-order mirror) fires exactly as if an operator moved the order.
 */
export async function syncInventoryShipmentTracking(
  container: MedusaContainer,
  input: SyncInventoryShipmentTrackingInput
): Promise<SyncInventoryShipmentTrackingResult> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const fulfilledOrders: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const tracking = input.tracking

  const awb = String(tracking.awb || "").trim()
  if (!awb) return { matched: false }

  // Numbers are compared without case: a push says NA…IN, an old row may hold
  // what a person typed.
  const shipments = await fulfilledOrders.listInventoryShipments({ awb: parcelNumberSpellings(awb) })
  const found = (Array.isArray(shipments) ? shipments : [shipments]).filter((s: any) => s && sameParcelNumber(s.awb, awb))
  const shipment = found.find((s: any) => s.status !== "cancelled") ?? found[0]
  if (!shipment) {
    // Not ours to handle — the account-level webhook also carries core-order
    // shipments (routed in #886). 200-and-log is the contract.
    return { matched: false }
  }

  const mapped = input.unconfirmed ? null : shipmentStatusFromTracking(tracking)
  const expected = tracking.estimated_delivery ? new Date(tracking.estimated_delivery) : null
  const { previousStatus, nextStatus, advance } = await moveShipmentStatus(
    container,
    shipment,
    mapped,
    expected && !Number.isNaN(expected.getTime()) ? expected : null
  )

  const heardAt = new Date().toISOString()
  const lines = trackingEventRecords(tracking, heardAt, {
    scans: isIndiaPost(tracking.carrier),
    unconfirmed: !!input.unconfirmed,
  })
  let metadata = appendTrackingEvents(shipment.metadata, lines, tracking.raw)
  if (input.unconfirmed) metadata = noteReportedDelivery(metadata, heardAt, lines[lines.length - 1]?.at ?? null)

  await fulfilledOrders.updateInventoryShipments({
    id: shipment.id,
    metadata,
  })

  // Resolve the linked order (and its sibling shipments) through the
  // inventory-orders ⇄ inventory-shipments link.
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  let order: { id: string; status: string } | null = null
  let siblingStatuses: string[] = [nextStatus]
  try {
    const { data } = await query.graph({
      entity: "inventory_shipment",
      fields: ["id", "inventory_orders.id", "inventory_orders.status"],
      filters: { id: shipment.id },
    })
    const linked = (data?.[0]?.inventory_orders || []).filter(Boolean)[0]
    if (linked?.id) {
      const { data: orders } = await query.graph({
        entity: "inventory_orders",
        fields: ["id", "status", "inventory_shipments.id", "inventory_shipments.status"],
        filters: { id: linked.id },
      })
      const row = orders?.[0]
      if (row?.id) {
        order = { id: row.id, status: String(row.status || "") }
        siblingStatuses = (row.inventory_shipments || [])
          .filter(Boolean)
          .map((s: any) => (s.id === shipment.id ? nextStatus : String(s.status || "created")))
      }
    }
  } catch (e) {
    logger.warn(
      `[Shipping Webhook] Could not resolve the order linked to shipment ${shipment.id} (AWB ${awb}): ${(e as Error)?.message}`
    )
  }

  if (advance) {
    try {
      const eventBus = container.resolve(Modules.EVENT_BUS) as IEventBusModuleService
      await eventBus.emit({
        name: INVENTORY_SHIPMENT_STATUS_CHANGED_EVENT,
        data: {
          id: shipment.id,
          awb,
          carrier: shipment.carrier,
          previous_status: previousStatus,
          status: nextStatus,
          order_id: order?.id ?? null,
          pickup_scheduled_date: shipment.pickup_scheduled_date ?? null,
        },
      })
    } catch {
      /* best-effort — tracking sync must not fail on event emit */
    }
  }

  const result: SyncInventoryShipmentTrackingResult = {
    matched: true,
    shipment_id: shipment.id,
    previous_shipment_status: previousStatus,
    shipment_status: nextStatus,
    shipment_status_changed: advance,
    order_id: order?.id,
    previous_order_status: order?.status,
    order_status: order?.status,
    order_status_changed: false,
  }

  /**
   * A material transfer booked with `auto_receive_on_delivery` is counted in by
   * the carrier's Delivered scan (founder decision 2026-12-18, hops between our
   * own units). Everything else keeps the rule: Delivered moves no stock.
   * Best-effort: an already-received transfer is refused by the receive guard,
   * and a failure here must not lose the tracking update above.
   */
  const autoReceiveId = shouldAutoReceiveTransfer(shipment.metadata, advance, nextStatus)
  if (autoReceiveId) {
    try {
      const notes = `${shipment.carrier || "Carrier"} marked AWB ${awb} delivered; counted in automatically.`
      // A producer's JYT fabric is counted in through its bill line, like the
      // maker's own count: the hold follows the fabric, the bill follows the
      // count, and a maker job waiting for it goes out. (It used to move the
      // stock only, so the paid job never started.)
      const line = await jytMaterialLineOfTransfer(container, autoReceiveId)
      if (line) {
        await receiveJytMaterial(container, {
          line_id: line.line_id,
          counted: line.quantity,
          notes,
          by: null,
          by_type: "admin",
        })
      } else {
        await receiveMaterialTransfer(container, { transferId: autoReceiveId, notes })
      }
      result.auto_received_transfer_id = autoReceiveId
    } catch (e) {
      logger.warn(
        `[Shipping Webhook] AWB ${awb} delivered but transfer ${autoReceiveId} was not counted in: ${(e as Error)?.message}`
      )
    }
  }

  if (order) {
    const desired = resolveOrderStatusUpdate(order.status, siblingStatuses)
    if (desired && desired !== order.status) {
      await updateInventoryOrderWorkflow(container).run({
        input: { id: order.id, update: { status: desired } },
      })
      result.order_status = desired
      result.order_status_changed = true
    }
  }

  return result
}

const syncInventoryShipmentTrackingStep = createStep(
  "sync-inventory-shipment-tracking",
  async (input: SyncInventoryShipmentTrackingInput, { container }) => {
    const result = await syncInventoryShipmentTracking(container, input)
    return new StepResponse(result)
  }
)

export const syncInventoryShipmentTrackingWorkflow = createWorkflow(
  "sync-inventory-shipment-tracking",
  (input: SyncInventoryShipmentTrackingInput) => {
    const result = syncInventoryShipmentTrackingStep(input)
    return new WorkflowResponse(result)
  }
)
