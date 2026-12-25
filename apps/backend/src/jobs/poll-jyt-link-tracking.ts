import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { isLinkConfigured, linkRequest } from "../lib/jyt-link"
import { syncOrderShipmentTrackingWorkflow } from "../workflows/orders/sync-order-shipment-tracking"

/**
 * #343 — on a partner's dedicated instance: keep courier parcels booked
 * through JYT up to date by POLLING JYT.
 *
 * Carriers push their status to JYT's webhook, not to the instance (the
 * instance has no carrier account). Rather than JYT pushing onwards, the
 * instance asks `/link/shipping/track/:awb` for each open parcel and feeds the
 * answer to the same forward-only, idempotent sync the carrier webhook uses on
 * JYT. Chosen for being the simplest thing that works: no inbound route on the
 * instance, and a missed hour corrects itself the next hour.
 *
 * A no-op wherever the link is not set up (JYT itself, and any instance
 * without `JYT_LINK_PRIVATE_KEY`).
 */
const MAX_PER_RUN = 100

export async function pollJytLinkTracking(
  container: MedusaContainer,
  request: typeof linkRequest = linkRequest
) {
  if (!isLinkConfigured()) return
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

  const { data: fulfillments } = await query.graph({
    entity: "fulfillment",
    fields: ["id", "data", "delivered_at", "canceled_at"],
    filters: { delivered_at: null, canceled_at: null },
  })
  const awbs = [
    ...new Set(
      ((fulfillments || []) as any[])
        .filter((f) => f?.data?.via === "jyt-link")
        .map((f) => String(f?.data?.waybill || f?.data?.tracking_number || "").trim())
        .filter(Boolean)
    ),
  ].slice(0, MAX_PER_RUN)

  let advanced = 0
  for (const awb of awbs) {
    try {
      const { tracking } = await request<{ tracking: any }>(
        `/link/shipping/track/${encodeURIComponent(awb)}`
      )
      if (!tracking?.awb) continue
      const { result } = await syncOrderShipmentTrackingWorkflow(container).run({ input: { tracking } })
      if (result?.matched && result?.status_changed) advanced++
    } catch (e: any) {
      logger.warn(`[jyt-link-poll] AWB ${awb} failed: ${e?.message || e}`)
    }
  }
  if (awbs.length) logger.info(`[jyt-link-poll] checked=${awbs.length} advanced=${advanced}`)
}

export default async function pollJytLinkTrackingJob(container: MedusaContainer) {
  return pollJytLinkTracking(container)
}

export const config = {
  name: "poll-jyt-link-tracking",
  schedule: "15 * * * *",
}
