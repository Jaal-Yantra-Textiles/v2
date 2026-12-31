import type { MedusaContainer } from "@medusajs/framework/types"

import { pollIndiaPostTracking } from "../lib/india-post/follow-parcels"
import { networkOnly } from "../lib/instance-profile"

/** The safety net behind India Post's pushes (`webhooks/shipping/track?carrier=india_post`). */
export const config = {
  name: "poll-india-post-tracking",
  schedule: "30 * * * *",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly((container: MedusaContainer) => pollIndiaPostTracking(container))
