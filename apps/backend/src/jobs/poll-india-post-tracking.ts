import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { indiaPostClient } from "../lib/india-post/quote"
import { readIndiaPostSettings } from "../lib/india-post/settings"
import { networkOnly } from "../lib/instance-profile"
import { FULLFILLED_ORDERS_MODULE } from "../modules/fullfilled_orders"
import { IndiaPostApiError, type FetchLike } from "../modules/shipping-providers/india-post/client"
import { indiaPostTracking } from "../modules/shipping-providers/india-post/tracking"
import { syncInventoryShipmentTrackingWorkflow } from "../workflows/inventory_orders/sync-inventory-shipment-tracking"
import { syncOrderShipmentTrackingWorkflow } from "../workflows/orders/sync-order-shipment-tracking"

/**
 * Hourly India Post tracking, for every parcel in one question: inventory-order
 * shipments, finished pieces and customer orders. Same shape as
 * poll-dtdc-tracking, and it feeds the same syncs, which only move forward.
 */
const OPEN_STATUSES = ["created", "pickup_scheduled", "picked_up", "in_transit", "out_for_delivery"]
const MAX_PER_RUN = 500
/** India Post has not switched tracking on for our account: ask again, but rarely. */
const NOT_ENABLED_WAIT_MS = 6 * 60 * 60_000

let askAgainAt = 0

/** [article number, fulfillment id] of every open India Post customer parcel. */
export const openIndiaPostParcels = (fulfillments: any[]): Map<string, string> =>
  new Map(
    fulfillments
      .filter((f) => String(f?.data?.carrier ?? "").toLowerCase() === "india_post")
      .map((f): [string, string] => [String(f.data.waybill || f.data.tracking_number || "").trim(), f.id])
      .filter(([awb]) => awb)
  )

export async function pollIndiaPostTracking(
  container: MedusaContainer,
  deps: { fetchImpl?: FetchLike; now?: () => number } = {}
) {
  const settings = readIndiaPostSettings()
  const now = (deps.now ?? Date.now)()
  if (!settings || now < askAgainAt) return
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const [shipments, { data: fulfillments }] = await Promise.all([
    (container.resolve(FULLFILLED_ORDERS_MODULE) as any).listInventoryShipments(
      { carrier: "india_post", status: OPEN_STATUSES },
      { select: ["id", "awb"], take: MAX_PER_RUN }
    ),
    container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "fulfillment",
      fields: ["id", "data"],
      filters: { delivered_at: null, canceled_at: null } as any,
    }),
  ])
  const parcels = openIndiaPostParcels(fulfillments)
  const numbers = [
    ...new Set([...shipments.map((s: any) => String(s.awb ?? "").trim()).filter(Boolean), ...parcels.keys()]),
  ].slice(0, MAX_PER_RUN) as string[]
  if (!numbers.length) return

  let answers: any[]
  try {
    answers = await indiaPostClient(settings, { fetchImpl: deps.fetchImpl }).trackBulk(numbers)
  } catch (e: any) {
    if (e instanceof IndiaPostApiError && e.status === 403) {
      askAgainAt = now + NOT_ENABLED_WAIT_MS
      logger.info("[india-post] tracking is not enabled for our account yet; asking again in 6 hours")
      return
    }
    logger.warn(`[india-post] tracking could not be read: ${e?.message}`)
    return
  }
  askAgainAt = 0

  let moved = 0
  for (const tracking of indiaPostTracking(answers)) {
    try {
      const inventory = await syncInventoryShipmentTrackingWorkflow(container).run({ input: { tracking } })
      if (inventory.result.matched) {
        if (inventory.result.shipment_status_changed) moved++
        continue
      }
      const fulfillment_id = parcels.get(tracking.awb)
      if (!fulfillment_id) continue
      const { result } = await syncOrderShipmentTrackingWorkflow(container).run({
        input: { tracking, fulfillment_id, notify_customer: true, complete_when_delivered: true },
      })
      if (result.status_changed) moved++
    } catch (e: any) {
      logger.warn(`[india-post] ${tracking.awb} could not be updated: ${e?.message}`)
    }
  }
  logger.info(`[india-post] tracked ${numbers.length} parcels, ${moved} moved on`)
}

export const config = {
  name: "poll-india-post-tracking",
  schedule: "30 * * * *",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly((container: MedusaContainer) => pollIndiaPostTracking(container))
