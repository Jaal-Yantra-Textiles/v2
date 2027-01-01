import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { FULLFILLED_ORDERS_MODULE } from "../modules/fullfilled_orders"
import { resolveShippingProvider } from "../modules/shipping-providers/resolver"
import type { ShippingProviderClient } from "../modules/shipping-providers/provider-interface"
import { syncOrderShipmentTrackingWorkflow } from "../workflows/orders/sync-order-shipment-tracking"
import { syncInventoryShipmentTrackingWorkflow } from "../workflows/inventory_orders/sync-inventory-shipment-tracking"
import { resolveShippingProviderForShipment } from "../lib/partner-courier-account"
import { partnerAccountIdOf } from "../modules/shipping-providers/partner-shipping-account"
import { SOCIALS_MODULE } from "../modules/socials"
import { isPartnerOwnedPlatform, isRetiredAccount } from "../modules/socials/lib/partner-providers"
import { bookedOverLink } from "../modules/shipping-providers/cod-carrier"
import { networkOnly } from "../lib/instance-profile"

/**
 * Keep Delhivery shipments' status current by POLLING.
 *
 * Shiprocket pushes status changes to `/webhooks/shipping/track` and everything
 * stays fresh for free. Delhivery's equivalent status push has to be switched on
 * by their account team, so until that happens a Delhivery parcel would sit at
 * "Awaiting shipping" in the UI forever no matter what the carrier knows.
 *
 * This closes that gap with the resolved provider's `track` — the adapter
 * returns the same normalized `TrackingResult` the webhook normalizers produce —
 * and feeds the SAME sync workflows the webhook uses, so both paths converge on
 * identical state. When the push is eventually enabled the webhook just gets
 * there first and this job finds nothing to change — the sync is forward-only
 * and idempotent, so the two never fight.
 *
 * Only open shipments are polled: anything already delivered or canceled is
 * terminal, and re-asking the carrier about it is pure quota burn.
 *
 * 🔴 Two kinds of shipment carry a Delhivery AWB: core-order fulfillments
 * (`data.waybill`) and supplier/inventory-order shipments (`inventory_shipment`).
 * Until Nov 2026 only the first was polled, so Neelkala's parcel (AWB
 * 41712510000125, delivered 2026-11-03) sat at "created" with every push
 * dropped and no poll to catch it.
 */

/** Inventory shipment states the carrier can still move. */
const OPEN_INVENTORY_SHIPMENT_STATUSES = [
  "created",
  "pickup_scheduled",
  "picked_up",
  "in_transit",
  "out_for_delivery",
]

/** Cap per run so a large backlog can't stall the scheduler or spam the API. */
const MAX_PER_RUN = 100

async function pollDelhiveryTracking(container: MedusaContainer) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

  let provider: ShippingProviderClient | null = null
  try {
    provider = await resolveShippingProvider(container, "delhivery")
  } catch (e: any) {
    // Delhivery not configured on this deployment — not an error. Debug, not
    // warn, or every install without it logs noise hourly. Parcels booked on a
    // partner's own account are still followed below.
    logger.debug?.(`[delhivery-poll] provider unavailable: ${e?.message}`)
  }
  if (provider && typeof provider.track !== "function") {
    // Every ShippingProviderClient implements `track`, so a resolved provider
    // without it is a misconfiguration, not a no-op — warn rather than debug, or
    // the poll goes silently dead while looking like there was nothing to do.
    logger.warn?.(
      "[delhivery-poll] configured delhivery provider lacks a track method — misconfiguration, skipping poll"
    )
    return
  }

  // `data` is JSONB and can't be filtered on, so pull open fulfillments and
  // narrow in memory (the same reason the webhook matches on
  // fulfillment_label.tracking_number rather than data.waybill).
  const { data: fulfillments } = await query.graph({
    entity: "fulfillment",
    fields: ["id", "data", "shipped_at", "delivered_at", "canceled_at"],
    filters: { delivered_at: null, canceled_at: null },
  })

  // #2949: awb → the booking's own refs. A B2B booking is stamped with the
  // account that made it, and the provider follows that stamp when tracking.
  const refs = new Map<string, Record<string, any>>()
  const delhiveryFulfillments = (fulfillments || []).filter(
    // JYT's own parcels for a dedicated server are followed by poll-jyt-link-tracking.
    (f: any) => f?.data?.carrier === "delhivery" && !!f?.data?.waybill && !bookedOverLink(f.data)
  )
  const fulfillmentAwbs = delhiveryFulfillments.map((f: any) => String(f.data.waybill))
  for (const f of delhiveryFulfillments) {
    if (f.data.provider_refs) refs.set(String(f.data.waybill), f.data.provider_refs)
  }

  await deleteFinishedRetiredAccounts(container, logger, fulfillments || [])

  const inventoryAwbs = await openInventoryShipmentAwbs(container, logger, refs)

  // One AWB is one carrier call, however many rows point at it.
  const open = Array.from(new Set([...inventoryAwbs, ...fulfillmentAwbs])).slice(
    0,
    MAX_PER_RUN
  )

  if (!open.length) {
    return
  }

  let checked = 0
  let advanced = 0

  for (const awb of open) {
    try {
      // The adapter takes a ShipmentRef and returns the normalized
      // TrackingResult directly — the exact shape the webhook normalizers
      // emit — so no client-envelope unpacking happens here.
      // A parcel on a partner's own account is asked about there.
      const ref = refs.get(awb)
      const client = partnerAccountIdOf(ref)
        ? await resolveShippingProviderForShipment(container, "delhivery", ref)
        : provider
      if (!client) continue
      const tracking = await client.track({ awb, provider_refs: ref })
      checked++

      // Try inventory shipments first, then core orders — same order as the
      // webhook, so a given AWB always resolves the same way.
      const { result: inv } = await syncInventoryShipmentTrackingWorkflow(
        container
      ).run({ input: { tracking } })
      if (inv.matched) {
        if (inv.shipment_status_changed) advanced++
        continue
      }

      const { result: order } = await syncOrderShipmentTrackingWorkflow(
        container
      ).run({ input: { tracking } })
      if (order.matched && order.status_changed) {
        advanced++
      }
    } catch (e: any) {
      // One dead AWB must not stop the batch.
      logger.warn(`[delhivery-poll] AWB ${awb} failed: ${e?.message || e}`)
    }
  }

  logger.info(
    `[delhivery-poll] checked=${checked}/${open.length} advanced=${advanced}`
  )
}

/**
 * A partner removed a courier account while its parcels were on the road: its
 * key was kept only to follow them. None left: the key goes.
 */
async function deleteFinishedRetiredAccounts(container: MedusaContainer, logger: any, open: any[]) {
  try {
    const socials: any = container.resolve(SOCIALS_MODULE)
    const rows = await socials.listSocialPlatforms({ category: "shipping", status: "inactive" }, { take: null })
    const inUse = new Set(open.map((f: any) => partnerAccountIdOf(f?.data)).filter(Boolean))
    const done = (rows || []).filter((r: any) => isPartnerOwnedPlatform(r) && isRetiredAccount(r) && !inUse.has(r.id))
    if (done.length) await socials.deleteSocialPlatforms(done.map((r: any) => r.id))
  } catch (e: any) {
    logger.warn(`[delhivery-poll] could not clear removed courier accounts: ${e?.message}`)
  }
}

async function openInventoryShipmentAwbs(
  container: MedusaContainer,
  logger: any,
  refs: Map<string, Record<string, any>>
): Promise<string[]> {
  try {
    const fulfilledOrders: any = container.resolve(FULLFILLED_ORDERS_MODULE)
    const shipments = await fulfilledOrders.listInventoryShipments({
      carrier: "delhivery",
      status: OPEN_INVENTORY_SHIPMENT_STATUSES,
    })
    for (const s of shipments || []) {
      const awb = String(s?.awb || "").trim()
      if (awb && s?.provider_refs) refs.set(awb, s.provider_refs)
    }
    return (shipments || [])
      .map((s: any) => String(s?.awb || "").trim())
      .filter(Boolean)
  } catch (e: any) {
    // Core-order polling must not die with it.
    logger.warn(`[delhivery-poll] could not list inventory shipments: ${e?.message || e}`)
    return []
  }
}

export const config = {
  name: "poll-delhivery-tracking",
  // Hourly. Delivery scans land a handful of times a day, so anything tighter
  // spends carrier quota to learn nothing.
  schedule: "0 * * * *",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(pollDelhiveryTracking)
