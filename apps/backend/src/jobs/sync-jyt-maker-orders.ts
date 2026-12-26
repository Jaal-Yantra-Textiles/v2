import type { MedusaContainer } from "@medusajs/framework/types"

import { sweepMakerOrders } from "../lib/jyt-maker-fulfilment"

/**
 * #3062 — on a dedicated instance, every 10 minutes: send JYT any order with
 * maker lines it has not received yet, withdraw cancelled ones, and read how
 * the rest are going (released, label booked, shipped, delivered), putting
 * the maker's parcel on the buyer's order. A no-op where the link is not set
 * up.
 */
export default async function syncJytMakerOrdersJob(container: MedusaContainer) {
  return sweepMakerOrders(container)
}

export const config = {
  name: "sync-jyt-maker-orders",
  schedule: "*/10 * * * *",
}
