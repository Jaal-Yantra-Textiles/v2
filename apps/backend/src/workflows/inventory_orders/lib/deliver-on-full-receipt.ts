import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { ORDER_INVENTORY_MODULE } from "../../../modules/inventory_orders"
import { mirrorInventoryOrderStatusToUnified } from "../dual-write-unified-order"
import { isFullyReceived, loadInventoryOrderFinishEvidence } from "./order-finished"

/**
 * An inventory order whose goods are counted in full is DONE — its status says so.
 *
 * Before this, a receipt posted the stock and released waiting runs but left the
 * status where it was: inv_order_01M896CN6Z7QNYB42GQ70E83GR (Kethiya silk, Bhagalpur
 * SHG → Dharamshala, 2026-12) sat at `Shipped` with 10/10 m received, and the only
 * way out was the hand-run `close-received-inventory-orders` job.
 *
 * Same quiet write as that job, for the same reasons:
 *  - compare-and-set on the status we read, so a concurrent cancel wins;
 *  - NO `inventory-order.status-changed` event: that event WhatsApps the supplier
 *    ("Delivered") and re-runs the run release this receipt already did. A message
 *    to a partner cannot be recalled; flipping a status should not send one.
 *  - mirror to the work order, and a timeline row saying what happened.
 */

/** Statuses a full receipt may close. Pending/Cancelled/Delivered are never touched. */
export const CLOSABLE_ON_RECEIPT = ["Shipped", "Partial", "Processing"] as const

export type DeliverOnReceiptPlan =
  | { deliver: true; from: string }
  | { deliver: false; reason: string }

export function planDeliverOnFullReceipt(input: {
  status: string | null | undefined
  lines: Array<{ quantity: number | string | null | undefined; received: number }>
}): DeliverOnReceiptPlan {
  const status = String(input.status ?? "")
  if (!(CLOSABLE_ON_RECEIPT as readonly string[]).includes(status)) {
    return { deliver: false, reason: `status ${status || "unknown"} is not closed by a receipt` }
  }
  if (!isFullyReceived(input.lines)) {
    return { deliver: false, reason: "not fully received" }
  }
  return { deliver: true, from: status }
}

export type DeliverOnReceiptOutcome = {
  delivered: boolean
  from?: string
  reason?: string
}

/** Never throws: the receipt is already recorded and must not roll back over a status. */
export async function deliverOnFullReceipt(
  container: any,
  orderId: string,
  source: string
): Promise<DeliverOnReceiptOutcome> {
  try {
    const evidence = await loadInventoryOrderFinishEvidence(container, orderId)
    if (!evidence) return { delivered: false, reason: "order not found" }

    const plan = planDeliverOnFullReceipt({ status: evidence.status, lines: evidence.lines })
    if (!plan.deliver) return { delivered: false, reason: plan.reason }

    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const at = new Date()
    const metadata = {
      ...(evidence.metadata ?? {}),
      delivered_on_full_receipt: { at: at.toISOString(), previous_status: plan.from, source },
    }
    const result = await pg.raw(
      `update inventory_orders
          set status = 'Delivered', metadata = ?::jsonb, updated_at = now()
        where id = ? and status = ? and deleted_at is null
       returning id`,
      [JSON.stringify(metadata), orderId, plan.from]
    )
    const rows = result?.rows ?? result ?? []
    if (!rows.length) {
      return { delivered: false, reason: `status moved from '${plan.from}' while closing` }
    }

    await mirrorInventoryOrderStatusToUnified(container, orderId).catch(() => undefined)

    const inventoryOrders: any = container.resolve(ORDER_INVENTORY_MODULE)
    await inventoryOrders
      .createInventoryOrderActivities({
        inventory_order_id: orderId,
        activity_type: "lifecycle_event",
        kind: "status_changed",
        actor_type: "system",
        actor_id: null,
        partner_id: null,
        channel: null,
        message_id: null,
        template_name: null,
        recipient: null,
        summary: `Received in full: ${plan.from} → Delivered. No partner message.`,
        payload: { previous_status: plan.from, status: "Delivered", delivered_on_full_receipt: true, source },
        occurred_at: at,
      })
      .catch(() => undefined)

    return { delivered: true, from: plan.from }
  } catch (e: any) {
    return { delivered: false, reason: e?.message ?? String(e) }
  }
}
