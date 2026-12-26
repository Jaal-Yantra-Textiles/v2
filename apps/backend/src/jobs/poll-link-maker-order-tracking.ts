import type { MedusaContainer } from "@medusajs/framework/types"

import { syncMakerOrderTracking } from "../lib/jyt-link-maker-shipments"

/**
 * #3062 — parcels a JYT maker ships for a dedicated instance's order have no
 * fulfilment on JYT for the carrier webhook to find, so JYT asks the carrier
 * each hour and moves the stand-in order on (shipped, delivered). The instance
 * reads that from `/link/maker-orders/:reference`. No money moves here: the
 * seller's deposit was charged when the label was booked.
 */
export default async function pollLinkMakerOrderTrackingJob(container: MedusaContainer) {
  return syncMakerOrderTracking(container)
}

export const config = {
  name: "poll-link-maker-order-tracking",
  schedule: "40 * * * *",
}
