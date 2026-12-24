import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { FULLFILLED_ORDERS_MODULE } from "../modules/fullfilled_orders"
import { resolveShippingProvider } from "../modules/shipping-providers/resolver"
import type { ShippingProviderClient } from "../modules/shipping-providers/provider-interface"
import { syncInventoryShipmentTrackingWorkflow } from "../workflows/inventory_orders/sync-inventory-shipment-tracking"
import { syncOrderShipmentTrackingWorkflow } from "../workflows/orders/sync-order-shipment-tracking"
import { networkOnly } from "../lib/instance-profile"

/**
 * Hourly DTDC tracking — inventory-order shipments AND customer orders.
 *
 * Customer orders (#2732, order #182): a drop-ship maker books DTDC, so the
 * parcel lives on `fulfillment.data.waybill` with `carrier: "dtdc"`. Until this
 * job looked at fulfillments, such an order sat at "fulfilled" forever. Now one
 * batch per hour asks DTDC about every open parcel and:
 *  - picked up / in transit → marks the order shipped and emails the buyer
 *    (the "being prepared" mail promised them that follow-up);
 *  - delivered → marks it delivered (buyer email + feedback request) and
 *    closes the order once every item is delivered.
 *
 * DTDC pushes no webhook to us, so without this a partner's DTDC shipment sat
 * at `created` forever. Same shape as poll-delhivery-tracking: list the open
 * DTDC shipments, ask DTDC's tracking API for each AWB, and feed the result to
 * the shared sync workflow (which moves the row forward only, emits the
 * status-changed event, and closes the order when everything is delivered).
 */
const OPEN_STATUSES = ["created", "pickup_scheduled", "picked_up", "in_transit", "out_for_delivery"]
const MAX_PER_RUN = 100

async function pollDtdcTracking(container: MedusaContainer) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)

  let provider: ShippingProviderClient
  try {
    provider = await resolveShippingProvider(container, "dtdc")
  } catch (e: any) {
    logger.debug?.(`[dtdc-poll] provider unavailable: ${e?.message}`)
    return
  }
  if (typeof provider?.track !== "function") {
    logger.warn?.("[dtdc-poll] dtdc provider has no track method, skipping")
    return
  }

  // #2949: awb → the booking's own refs. A B2B booking is stamped with the
  // account that made it, and the provider follows that stamp when tracking.
  const refs = new Map<string, Record<string, any>>()
  let awbs: string[] = []
  try {
    const fulfilledOrders: any = container.resolve(FULLFILLED_ORDERS_MODULE)
    const shipments = await fulfilledOrders.listInventoryShipments({
      carrier: "dtdc",
      status: OPEN_STATUSES,
    })
    awbs = Array.from(
      new Set((shipments || []).map((s: any) => String(s?.awb || "").trim()).filter(Boolean))
    ).slice(0, MAX_PER_RUN) as string[]
    for (const s of shipments || []) {
      const awb = String(s?.awb || "").trim()
      if (awb && s?.provider_refs) refs.set(awb, s.provider_refs)
    }
  } catch (e: any) {
    logger.warn(`[dtdc-poll] could not list inventory shipments: ${e?.message || e}`)
  }
  // Customer-order parcels. `data` is JSONB and can't be filtered on, so pull
  // the open fulfillments and narrow in memory (same as the Delhivery poll).
  const orderParcels = new Map<string, string>() // awb → fulfillment id
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: fulfillments } = await query.graph({
      entity: "fulfillment",
      fields: ["id", "data", "delivered_at", "canceled_at"],
      filters: { delivered_at: null, canceled_at: null },
    })
    for (const [awb, id] of openDtdcFulfillmentAwbs(fulfillments)) {
      if (!orderParcels.has(awb)) orderParcels.set(awb, id)
    }
    for (const f of fulfillments || []) {
      const awb = String(f?.data?.waybill || f?.data?.tracking_number || "").trim()
      if (awb && f?.data?.provider_refs && !refs.has(awb)) refs.set(awb, f.data.provider_refs)
    }
  } catch (e: any) {
    logger.warn(`[dtdc-poll] could not list order fulfillments: ${e?.message || e}`)
  }

  const inventorySet = new Set(awbs)
  const all = Array.from(new Set([...awbs, ...orderParcels.keys()])).slice(0, MAX_PER_RUN)
  if (!all.length) return

  let checked = 0
  let advanced = 0
  let closed = 0
  for (const awb of all) {
    try {
      const tracking = await provider.track({ awb, provider_refs: refs.get(awb) })
      checked++
      if (inventorySet.has(awb)) {
        const { result } = await syncInventoryShipmentTrackingWorkflow(container).run({
          input: { tracking },
        })
        if (result?.matched) {
          if (result?.shipment_status_changed) advanced++
          continue
        }
      }
      if (orderParcels.has(awb)) {
        const { result } = await syncOrderShipmentTrackingWorkflow(container).run({
          input: {
            tracking,
            fulfillment_id: orderParcels.get(awb),
            notify_customer: true,
            complete_when_delivered: true,
          },
        })
        if (result?.status_changed) advanced++
        if (result?.order_completed) closed++
      }
    } catch (e: any) {
      logger.warn(`[dtdc-poll] AWB ${awb} failed: ${e?.message || e}`)
    }
  }
  logger.info(
    `[dtdc-poll] checked=${checked}/${all.length} advanced=${advanced} orders_closed=${closed}`
  )
}

/**
 * PURE — [awb, fulfillment id] for every open DTDC customer-order parcel.
 * The carrier is matched case-blind: an AWB attached by hand may say "DTDC".
 */
export function openDtdcFulfillmentAwbs(fulfillments: any[] | undefined): Array<[string, string]> {
  const out: Array<[string, string]> = []
  for (const f of fulfillments || []) {
    if (!f?.id || f?.delivered_at || f?.canceled_at) continue
    const carrier = String(f?.data?.carrier || f?.data?.external_attachment?.carrier || "").toLowerCase()
    if (carrier !== "dtdc") continue
    const awb = String(f?.data?.waybill || f?.data?.tracking_number || "").trim()
    if (awb) out.push([awb, String(f.id)])
  }
  return out
}

export const config = {
  name: "poll-dtdc-tracking",
  schedule: "15 * * * *",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(pollDtdcTracking)
