import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { settleDyeJob } from "../workflows/dye-jobs/dye-job"
import { networkOnly } from "../lib/instance-profile"

/**
 * #2766 — a dyer completed a dye job: swap the undyed metres at their unit
 * for the dyed ones, draft the return, and ask staff to check the fabric.
 * Every other run is ignored. Best-effort: completion has already committed;
 * a job that could not settle says why on the run and in the admin feed, and
 * POST /admin/dye-jobs/:id/settle retries it.
 */
async function dyeJobSettleHandler({
  event,
  container,
}: SubscriberArgs<{ id?: string; production_run_id?: string }>) {
  const runId = event.data?.production_run_id || event.data?.id
  if (!runId) return
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const out: any = await settleDyeJob(container, runId)
    if (out.settled) logger.info(`[dye-job] run ${runId}: ${out.consume} m in, ${out.stock} m out`)
    else if (out.reason !== "not_a_dye_job") logger.warn(`[dye-job] run ${runId}: not settled — ${out.reason}`)
  } catch (e: any) {
    logger.error(`[dye-job] run ${runId}: settle failed — ${e?.message ?? e}`)
  }
}

export const config: SubscriberConfig = {
  event: "production_run.completed",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(dyeJobSettleHandler)
