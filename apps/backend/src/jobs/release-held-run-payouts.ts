import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { networkOnly } from "../lib/instance-profile"
import { releaseHeldRunPayouts } from "../workflows/payment_submissions/lib/release-held-run-payouts"

/**
 * #3095 — daily: the held part of a run payout (retention) goes for payment
 * once its hold has ended and no quality failure that is the maker's fault is
 * open on the run. The counts are logged every run, so "nothing was due" and
 * "everything failed" never read the same.
 */
async function releaseHeldRunPayoutsJob(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const out = await releaseHeldRunPayouts(container)
    logger.info(
      `[release-held-run-payouts] due ${out.due}; released ${out.released.length}; ` +
        `still blocked by a quality failure ${out.blocked.length}; failed ${out.failed.length}` +
        (out.failed.length ? ` (${out.failed.join(", ")})` : "")
    )
  } catch (e: any) {
    logger.error(`[release-held-run-payouts] Error: ${e?.message}`)
  }
}

export const config = {
  name: "release-held-run-payouts",
  // Daily, 04:30 UTC — after the short-close sweep.
  schedule: "30 4 * * *",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(releaseHeldRunPayoutsJob)
