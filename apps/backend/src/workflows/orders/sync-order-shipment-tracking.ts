import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import {
  completeOrderWorkflow,
  createOrderShipmentWorkflow,
  markOrderFulfillmentAsDeliveredWorkflow,
} from "@medusajs/medusa/core-flows"
import type { TrackingResult } from "../../modules/shipping-providers/provider-interface"
import { buildAttachAwbLabels, deriveFulfillmentState } from "./shiprocket-attach-awb"
import { appendTrackingEvents, trackingEventRecords } from "../inventory_orders/lib/shipment-tracking"
import { isIndiaPost, parcelNumberSpellings, sameParcelNumber } from "../../lib/carrier-name"
import { noteReportedDelivery } from "../../lib/india-post/reported-delivery"

/**
 * Core-order counterpart of `syncInventoryShipmentTracking` (#888 → #1111).
 *
 * The account-level Shiprocket webhook carries BOTH inventory-order shipments
 * (matched on the `inventory_shipment.awb` column) AND retail/core-order
 * shipments — the latter store their AWB only on `fulfillment.data`, so they
 * were previously logged-and-swallowed. This routes a core-order push to its
 * fulfillment and advances the order's fulfillment status (shipped → delivered)
 * from the carrier's real state, the same way `attachExistingShiprocketAwb`
 * does on demand. Works identically for domestic and international shipments —
 * both persist a `fulfillment_label` with the AWB as its tracking number.
 *
 * Forward-only + idempotent: a fulfillment already shipped/delivered isn't
 * re-shipped/re-delivered, so webhook retries and out-of-order pushes are safe.
 */

export type SyncOrderShipmentTrackingInput = {
  tracking: Pick<
    TrackingResult,
    "carrier" | "awb" | "current_status" | "current_status_code" | "estimated_delivery"
  > & { raw?: any; events?: TrackingResult["events"] }
  /**
   * A delivery the courier pushed and its tracking has not confirmed (India
   * Post). Written on the history and marked for the hourly lookup; nothing is
   * shipped, delivered, emailed or closed.
   */
  unconfirmed?: boolean
  /**
   * The fulfillment the caller already knows carries this AWB. A poller that
   * found the parcel on `fulfillment.data.waybill` passes it, so a parcel whose
   * label row is missing (booked outside the label flow, or wiped by an earlier
   * `labels: []` ship) is still matched — and gets its label row back.
   */
  fulfillment_id?: string
  /**
   * Email the buyer on shipped / delivered (the `shipment.created` /
   * `delivery.created` mails). Off by default: the Shiprocket webhook has always
   * moved orders silently. The DTDC poller turns it on (#2732 — the drop-ship
   * "being prepared" mail promises a follow-up once the parcel is picked up).
   */
  notify_customer?: boolean
  /** Close (complete) the order once every item is delivered. */
  complete_when_delivered?: boolean
}

export type SyncOrderShipmentTrackingResult = {
  matched: boolean
  fulfillment_id?: string
  order_id?: string
  /** What we advanced the fulfillment to (or left it at). */
  synced_state?: "shipped" | "delivered" | "pending"
  status_changed?: boolean
  /** True when this call closed (completed) the order. */
  order_completed?: boolean
}

/**
 * PURE — should a delivered order be closed? Only a live order (not already
 * completed, canceled or archived) whose every item has been delivered in full.
 */
export function shouldCompleteDeliveredOrder(order: any): boolean {
  if (!order) return false
  if (["completed", "canceled", "archived", "draft"].includes(String(order.status))) return false
  const items: any[] = order.items || []
  if (!items.length) return false
  return items.every((i: any) => {
    const qty = Number(i?.detail?.quantity ?? i?.quantity) || 0
    const delivered = Number(i?.detail?.delivered_quantity) || 0
    return qty > 0 && delivered >= qty
  })
}

export type FulfillmentTimestamps = {
  shipped_at?: unknown
  delivered_at?: unknown
  canceled_at?: unknown
}

export type FulfillmentSyncAction = "none" | "ship" | "deliver" | "ship_and_deliver"

/**
 * Pure forward-only decision: given the carrier-derived coarse state and the
 * fulfillment's current shipped/delivered/canceled timestamps, what should the
 * webhook do? Never regresses (a delivered fulfillment stays delivered), never
 * touches a canceled one, and idempotently no-ops when already in the target
 * state. Exported for unit testing.
 */
export function resolveFulfillmentSyncAction(
  derived: "delivered" | "shipped" | "pending",
  f: FulfillmentTimestamps | null | undefined
): FulfillmentSyncAction {
  if (f?.canceled_at) return "none"
  const shipped = !!f?.shipped_at
  const delivered = !!f?.delivered_at
  if (derived === "delivered") {
    if (delivered) return "none"
    return shipped ? "deliver" : "ship_and_deliver"
  }
  if (derived === "shipped") {
    return shipped ? "none" : "ship"
  }
  return "none"
}

export async function syncOrderShipmentTracking(
  container: MedusaContainer,
  input: SyncOrderShipmentTrackingInput
): Promise<SyncOrderShipmentTrackingResult> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const fulfillmentModule: any = container.resolve(Modules.FULFILLMENT)
  const tracking = input.tracking

  const awb = String(tracking.awb || "").trim()
  if (!awb) return { matched: false }

  // AWB → core fulfillment, via the queryable label tracking number the
  // shipment flow stamps on generation (data.waybill is JSONB and can't be
  // filtered). Filter fulfillments by the nested `labels.tracking_number`, then
  // confirm the match in JS (defensive against a filter that over-returns).
  const FULFILLMENT_FIELDS = [
      "id",
      "data",
      "shipped_at",
      "delivered_at",
      "canceled_at",
      "labels.id",
      "labels.tracking_number",
      "labels.tracking_url",
      "labels.label_url",
      "order.id",
      "order.items.id",
      "order.items.detail.quantity",
      "order.items.quantity",
    ]
  const { data: fulfillments } = await query.graph({
    entity: "fulfillment",
    fields: FULFILLMENT_FIELDS,
    // Without case: a push says NA…IN, an old label may hold what a person typed.
    filters: { labels: { tracking_number: parcelNumberSpellings(awb) } },
  })
  const carrying = (fulfillments || []).filter((f: any) =>
    (f?.labels || []).some((l: any) => sameParcelNumber(l?.tracking_number, awb))
  )
  let fulfillment = carrying.find((f: any) => !f.canceled_at) ?? carrying[0]
  // The caller's hint, accepted only when that fulfillment's own data names
  // this AWB — a hint never points a scan at someone else's parcel.
  if (!fulfillment && input.fulfillment_id) {
    const { data: hinted } = await query.graph({
      entity: "fulfillment",
      fields: FULFILLMENT_FIELDS,
      filters: { id: input.fulfillment_id },
    })
    const f = hinted?.[0]
    const dataAwb = String(f?.data?.waybill || f?.data?.tracking_number || "").trim()
    if (f && sameParcelNumber(dataAwb, awb)) fulfillment = f
  }
  if (!fulfillment) {
    // Not a core-order shipment we know (or the inventory path already handled
    // it) — 200-and-log is the webhook contract.
    return { matched: false }
  }
  const fulfillmentId = fulfillment.id
  const order = fulfillment.order
  const orderId = order?.id

  // Always record the scan (even when the status doesn't move) — the history is
  // how Shiprocket's under-documented status ids get confirmed empirically.
  const heardAt = new Date().toISOString()
  const lines = trackingEventRecords(tracking, heardAt, {
    scans: isIndiaPost(tracking.carrier),
    unconfirmed: !!input.unconfirmed,
  })
  let data = appendTrackingEvents(fulfillment.data, lines, tracking.raw)
  if (input.unconfirmed) data = noteReportedDelivery(data, heardAt, lines[lines.length - 1]?.at ?? null)
  await fulfillmentModule.updateFulfillment(fulfillmentId, { data })

  const derived = input.unconfirmed
    ? "pending"
    : deriveFulfillmentState(
        tracking.current_status_code != null
          ? Number(tracking.current_status_code)
          : undefined,
        tracking.current_status
      )
  const action = resolveFulfillmentSyncAction(derived, fulfillment)

  const result: SyncOrderShipmentTrackingResult = {
    matched: true,
    fulfillment_id: fulfillmentId,
    order_id: orderId,
    synced_state: derived,
    status_changed: false,
  }

  if (action === "none" || !orderId) {
    return result
  }

  const items = (order.items || []).map((i: any) => ({
    id: i.id,
    quantity: Number(i.detail?.quantity ?? i.quantity) || 1,
  }))

  const notify = input.notify_customer === true

  // Mark shipped. NOT `labels: []`: core's create-shipment hands `labels` to
  // `updateFulfillment`, which REPLACES the collection — an empty array deleted
  // the very AWB label this sync matches on, so the later "delivered" scan
  // never found the parcel again, and the shipped mail refused (no tracking).
  // Carry the existing rows through, adding the AWB row if it was missing.
  const labels = buildAttachAwbLabels(fulfillment.labels, {
    tracking_number: awb,
    tracking_url: String(fulfillment.data?.tracking_url || ""),
    label_url: String(fulfillment.data?.label_url || ""),
  })
  if (action === "ship" || action === "ship_and_deliver") {
    try {
      await createOrderShipmentWorkflow(container).run({
        input: {
          order_id: orderId,
          fulfillment_id: fulfillmentId,
          items,
          labels: labels as any,
          no_notification: !notify,
        },
      })
      result.status_changed = true
    } catch (e: any) {
      logger.warn(
        `[Shipping Webhook] mark-shipped skipped for fulfillment ${fulfillmentId} (AWB ${awb}): ${e?.message}`
      )
    }
  }

  if (action === "deliver" || action === "ship_and_deliver") {
    try {
      await markOrderFulfillmentAsDeliveredWorkflow(container).run({
        input: {
          orderId: orderId,
          fulfillmentId: fulfillmentId,
          no_notification: !notify,
        } as any,
      })
      result.status_changed = true
    } catch (e: any) {
      logger.warn(
        `[Shipping Webhook] mark-delivered skipped for fulfillment ${fulfillmentId} (AWB ${awb}): ${e?.message}`
      )
    }
  }

  // Close the order once the carrier has delivered everything. Re-read: the
  // delivered quantities were just written by the step above.
  if (input.complete_when_delivered && derived === "delivered") {
    try {
      const { data: orders } = await query.graph({
        entity: "order",
        fields: ["id", "status", "items.id", "items.quantity", "items.detail.quantity", "items.detail.delivered_quantity"],
        filters: { id: orderId },
      })
      if (shouldCompleteDeliveredOrder(orders?.[0])) {
        await completeOrderWorkflow(container).run({ input: { orderIds: [orderId] } })
        result.order_completed = true
        result.status_changed = true
      }
    } catch (e: any) {
      logger.warn(`[Shipping Webhook] complete skipped for order ${orderId} (AWB ${awb}): ${e?.message}`)
    }
  }

  return result
}

const syncOrderShipmentTrackingStep = createStep(
  "sync-order-shipment-tracking",
  async (input: SyncOrderShipmentTrackingInput, { container }) => {
    const result = await syncOrderShipmentTracking(container, input)
    return new StepResponse(result)
  }
)

export const syncOrderShipmentTrackingWorkflow = createWorkflow(
  "sync-order-shipment-tracking",
  (input: SyncOrderShipmentTrackingInput) => {
    const result = syncOrderShipmentTrackingStep(input)
    return new WorkflowResponse(result)
  }
)
