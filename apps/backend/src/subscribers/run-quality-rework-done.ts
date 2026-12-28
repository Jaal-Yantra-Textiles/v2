import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { networkOnly } from "../lib/instance-profile"
import { onRunReworkTaskCompleted } from "../workflows/production-runs/lib/run-quality-failures"

/**
 * #3095 — a task was updated; if it is the current "Run rework" task of a
 * quality failure and it is completed, the pieces are reworked and nothing
 * comes off the maker's pay. Idempotent: one conditional UPDATE, so a
 * repeated event finds it already recorded.
 */
async function runQualityReworkDoneHandler({ event, container }: SubscriberArgs<{ id: string }>) {
  const taskId = event.data?.id
  if (!taskId) return
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const out = await onRunReworkTaskCompleted(container, taskId)
    if (out.reworked) logger.info(`[run-quality] task ${taskId}: failure ${out.failure_id} reworked`)
  } catch (e: any) {
    logger.error(`[run-quality] task ${taskId}: could not record the rework — ${e?.message ?? e}`)
  }
}

export const config: SubscriberConfig = {
  event: "tasks.task.updated",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(runQualityReworkDoneHandler)
