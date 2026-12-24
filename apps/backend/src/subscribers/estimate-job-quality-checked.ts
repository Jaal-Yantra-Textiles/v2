import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { onEstimateJobTaskCompleted } from "../workflows/design-inquiries/estimate-job-quality-check"
import { networkOnly } from "../lib/instance-profile"

/**
 * #2753 QC — a task was updated; if it is a producer's finished quality check,
 * the job is checked and the balance is payable; if it is a maker's finished
 * rework, the producer gets a new check. Covers every way a task is
 * completed (the admin included); the partner's own "finish" also records it
 * inline. Idempotent: the second one finds it already recorded.
 */
async function estimateJobQualityCheckedHandler({
  event,
  container,
}: SubscriberArgs<{ id: string }>) {
  const taskId = event.data?.id
  if (!taskId) return
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const out: any = await onEstimateJobTaskCompleted(container, taskId)
    if (out.checked?.recorded) logger.info(`[estimate-job-qc] task ${taskId}: job ${out.checked.job_id} checked, balance payable`)
    if (out.reworked?.opened) logger.info(`[estimate-job-qc] task ${taskId}: rework done, new check ${out.reworked.task_id}`)
  } catch (e: any) {
    logger.error(`[estimate-job-qc] task ${taskId}: could not record the quality check — ${e?.message ?? e}`)
  }
}

export const config: SubscriberConfig = {
  event: "tasks.task.updated",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(estimateJobQualityCheckedHandler)
