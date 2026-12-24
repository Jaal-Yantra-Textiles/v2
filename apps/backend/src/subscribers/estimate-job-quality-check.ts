import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { openEstimateJobQualityCheck } from "../workflows/design-inquiries/estimate-job-quality-check"
import { networkOnly } from "../lib/instance-profile"

/**
 * #2753 QC — a maker finished an estimate job: the producer gets a "Maker job
 * quality check" task. Every other run is ignored. Best-effort, like the
 * payout auto-draft on the same event: completion has already committed.
 */
async function estimateJobQualityCheckHandler({
  event,
  container,
}: SubscriberArgs<{ id?: string; production_run_id?: string }>) {
  const runId = event.data?.production_run_id || event.data?.id
  if (!runId) return
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const out = await openEstimateJobQualityCheck(container, runId)
    if (out.opened) {
      logger.info(`[estimate-job-qc] run ${runId}: quality-check task ${out.task_id} for job ${out.job_id}`)
    }
  } catch (e: any) {
    logger.error(`[estimate-job-qc] run ${runId}: could not open the producer's quality check — ${e?.message ?? e}`)
  }
}

export const config: SubscriberConfig = {
  event: "production_run.completed",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(estimateJobQualityCheckHandler)
