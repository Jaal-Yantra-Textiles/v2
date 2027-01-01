import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { indiaPostClient } from "./quote"
import { dueForUnconfirmedAlert, REPORTED_DELIVERY_KEY, reportedDelivery, unconfirmedDeliveryNotice } from "./reported-delivery"
import { readIndiaPostSettings } from "./settings"
import { INDIA_POST_SPELLINGS, isIndiaPost, parcelNumber, sameParcelNumber } from "../carrier-name"
import { FULLFILLED_ORDERS_MODULE } from "../../modules/fullfilled_orders"
import { IndiaPostApiError, type FetchLike } from "../../modules/shipping-providers/india-post/client"
import { indiaPostTracking } from "../../modules/shipping-providers/india-post/tracking"
import { syncInventoryShipmentTrackingWorkflow } from "../../workflows/inventory_orders/sync-inventory-shipment-tracking"
import { syncOrderShipmentTrackingWorkflow } from "../../workflows/orders/sync-order-shipment-tracking"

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

/**
 * [article number, fulfillment id] of every open India Post customer parcel.
 * A number attached by hand is stored as `india post` on older rows, and may
 * be in small letters: both are the same parcel.
 */
export const openIndiaPostParcels = (fulfillments: any[]): Map<string, string> =>
  new Map(
    fulfillments
      .filter((f) => isIndiaPost(f?.data?.carrier))
      .map((f): [string, string] => [parcelNumber(f.data.waybill || f.data.tracking_number), f.id])
      .filter(([awb]) => awb)
  )

type Deps = { fetchImpl?: FetchLike; now?: () => number; /** Ask about this parcel alone. */ only?: string }

/** Every open India Post parcel: supplier shipments, and customer parcels not yet delivered. */
async function readOpenParcels(container: MedusaContainer) {
  const [shipments, { data: fulfillments }] = await Promise.all([
    (container.resolve(FULLFILLED_ORDERS_MODULE) as any).listInventoryShipments(
      { carrier: INDIA_POST_SPELLINGS, status: OPEN_STATUSES },
      { select: ["id", "awb", "metadata"], take: MAX_PER_RUN }
    ),
    container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "fulfillment",
      fields: ["id", "data"],
      filters: { delivered_at: null, canceled_at: null } as any,
    }),
  ])
  return { shipments: shipments as any[], fulfillments: (fulfillments as any[]).filter((f) => isIndiaPost(f?.data?.carrier)) }
}

export async function pollIndiaPostTracking(container: MedusaContainer, deps: Deps = {}) {
  const settings = readIndiaPostSettings()
  if (!settings) return
  const now = (deps.now ?? Date.now)()
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    if (now >= askAgainAt) await askIndiaPost(container, settings, now, deps)
  } finally {
    // The hourly run, whatever India Post answered: a delivery they pushed and
    // never confirmed must reach a person even while their tracking is shut.
    if (!deps.only) {
      await alertUnconfirmedDeliveries(container, now).catch((e: any) =>
        logger.warn(`[india-post] unconfirmed deliveries could not be checked: ${e?.message}`)
      )
    }
  }
}

async function askIndiaPost(container: MedusaContainer, settings: NonNullable<ReturnType<typeof readIndiaPostSettings>>, now: number, deps: Deps) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const { shipments, fulfillments } = await readOpenParcels(container)
  const parcels = openIndiaPostParcels(fulfillments)
  // A delivery India Post pushed and has not confirmed is asked about first,
  // so a long list never leaves it waiting.
  const reported = new Set(
    [
      ...shipments.filter((s) => reportedDelivery(s.metadata)).map((s) => parcelNumber(s.awb)),
      ...fulfillments.filter((f) => reportedDelivery(f.data)).map((f) => parcelNumber(f.data.waybill || f.data.tracking_number)),
    ].filter(Boolean)
  )
  const all = [...new Set([...shipments.map((s) => parcelNumber(s.awb)).filter(Boolean), ...parcels.keys()])]
  const numbers = [...all.filter((n) => reported.has(n)), ...all.filter((n) => !reported.has(n))]
    .filter((n) => !deps.only || sameParcelNumber(n, deps.only))
    .slice(0, MAX_PER_RUN)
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
      const fulfillment_id = parcels.get(parcelNumber(tracking.awb))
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

/** For tests: forget that India Post's tracking said no. */
export const resetIndiaPostTrackingWait = () => {
  askAgainAt = 0
}

// ─── A delivery pushed, and not confirmed for a day ─────────────────────────

const ALERTED = `{${REPORTED_DELIVERY_KEY},alerted_at}`

/**
 * Tell staff, once per parcel, that India Post pushed a delivery its tracking
 * has not confirmed in 24 hours. The parcel still reads as on the way, so a
 * person has to look. The parcel is claimed before the bell is raised (two
 * runs at once raise one), and let go again when the bell could not be raised.
 */
export async function alertUnconfirmedDeliveries(container: MedusaContainer, now: number): Promise<number> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const { shipments, fulfillments } = await readOpenParcels(container)
  const due = [
    ...shipments
      .filter((s) => dueForUnconfirmedAlert(s.metadata, now))
      .map((s) => ({ table: "inventory_shipment", column: "metadata", id: s.id as string, awb: parcelNumber(s.awb), blob: s.metadata })),
    ...fulfillments
      .filter((f) => dueForUnconfirmedAlert(f.data, now))
      .map((f) => ({ table: "fulfillment", column: "data", id: f.id as string, awb: parcelNumber(f.data.waybill || f.data.tracking_number), blob: f.data })),
  ]
  let told = 0
  for (const p of due) {
    const claimed = await pg.raw(
      `update "${p.table}" set "${p.column}" = jsonb_set("${p.column}", ?::text[], to_jsonb(?::text))
        where id = ? and "${p.column}" #>> ?::text[] is null returning id`,
      [ALERTED, new Date(now).toISOString(), p.id, ALERTED]
    )
    if (!claimed.rows?.length) continue
    const report = reportedDelivery(p.blob)!
    try {
      await (container.resolve(Modules.NOTIFICATION) as any).createNotifications({
        to: "",
        channel: "feed",
        template: "admin-ui",
        data: unconfirmedDeliveryNotice(p.awb, report.reported_at, p.table === "fulfillment" ? { fulfillment_id: p.id } : { inventory_shipment_id: p.id }),
      })
      told++
    } catch (e: any) {
      await pg.raw(`update "${p.table}" set "${p.column}" = jsonb_set("${p.column}", ?::text[], 'null'::jsonb) where id = ?`, [ALERTED, p.id])
      logger.warn(`[india-post] ${p.awb}: staff could not be told about an unconfirmed delivery: ${e?.message}`)
    }
  }
  return told
}
