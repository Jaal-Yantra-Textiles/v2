import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { lapseExpiredMaterialHolds } from "../lib/jyt-materials"
import { networkOnly } from "../lib/instance-profile"

/**
 * #2990 — a producer attached JYT's material and did not pay within the hold
 * period (7 days by default, `JYT_MATERIAL_HOLD_DAYS`): the line lapses, the
 * stock is free for someone else, and the unpaid bill is closed. A bill with
 * money on it is never lapsed (a late webhook is healed instead).
 *
 * Kill switch: JYT_MATERIAL_HOLD_LAPSE=false.
 */
async function lapseJytMaterialHolds(container: MedusaContainer) {
  if (process.env.JYT_MATERIAL_HOLD_LAPSE === "false") return
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const lapsed = await lapseExpiredMaterialHolds(container)
    if (lapsed.length) logger.info(`[jyt-material] unpaid holds lapsed: ${lapsed.join(", ")}`)
  } catch (e: any) {
    logger.warn(`[jyt-material] lapse sweep failed: ${e?.message || e}`)
  }
}

export const config = {
  name: "lapse-jyt-material-holds",
  // Hourly: a hold ends within an hour of its date.
  schedule: "20 * * * *",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(lapseJytMaterialHolds)
