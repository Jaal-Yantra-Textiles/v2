import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { creditCancelledEstimateRun } from "../lib/estimate-run-cancel-credit"
import { networkOnly } from "../lib/instance-profile"

/**
 * #3125 hardening — a cancelled maker run of an accepted estimate: the unmade
 * share comes off the producer's bill, and a house store's ledger gets it back.
 * See `lib/estimate-run-cancel-credit.ts`.
 */
async function estimateRunCancelledCredit({
  event,
  container,
}: SubscriberArgs<{ id?: string; production_run_id?: string; notes?: string }>) {
  const runId = event.data?.production_run_id || event.data?.id
  if (!runId) return
  try {
    await creditCancelledEstimateRun(container, String(runId), event.data?.notes ?? null)
  } catch (e: any) {
    const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
    logger?.error?.(`[estimate-run-cancelled-credit] run ${runId}: ${e?.message || e}`)
  }
}

export const config: SubscriberConfig = {
  event: "production_run.cancelled",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(estimateRunCancelledCredit)
