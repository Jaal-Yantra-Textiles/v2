import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { releaseDeclinedEstimateRun } from "../workflows/design-inquiries/release-declined-estimate-run"
import { networkOnly } from "../lib/instance-profile"
import { alertAdmin } from "../lib/payments/purchase-bill-payu"

/**
 * #2753 S2d — a maker turned down the job their accepted estimate became.
 *
 * The decline route queues every declined run for ADMIN reassignment, which
 * is right for work we commissioned and wrong here: the producer chose this
 * maker, so the producer chooses again. Release it back to them.
 */
async function estimateRunDeclined({
  event,
  container,
}: SubscriberArgs<{ id?: string; production_run_id?: string }>) {
  const runId = event.data?.production_run_id || event.data?.id
  if (!runId) return
  try {
    await releaseDeclinedEstimateRun(container, String(runId))
  } catch (e: any) {
    const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
    logger?.error?.(`[estimate-run-declined] run ${runId}: ${e?.message || e}`)
    // The release is all or nothing: a failure changed nothing, so a person must hear of it.
    await alertAdmin(
      container,
      "A maker declined a producer's job, and releasing it failed",
      `Run ${runId}: ${e?.message || e}. Nothing was changed (the acceptance, the bill and the runs are as before). Retry, or release it by hand.`
    )
  }
}

export const config: SubscriberConfig = {
  event: "production_run.declined",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(estimateRunDeclined)
