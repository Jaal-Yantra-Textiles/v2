import { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { Logger } from "@medusajs/types"

import { networkOnly } from "../lib/instance-profile"
import { TASKS_MODULE } from "../modules/tasks"
import { finishRunWhenStepsDone } from "../workflows/production-runs/lib/finish-run-when-steps-done"

/**
 * A step was updated. When it was the last one of a production run, the run is
 * finished and waits for a count (#2274). It is never completed from here: see
 * `finishRunWhenStepsDone`.
 */
async function productionRunTaskUpdatedHandler({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER) as Logger

  try {
    // Read the step itself, never the search index: the index is filled a moment
    // after the write, so a step ticked soon after it was added was not found and
    // the run silently never finished.
    const tasks: any = container.resolve(TASKS_MODULE)
    const task = await tasks.retrieveTask(data.id, { select: ["id", "metadata"] })
    const productionRunId = task?.metadata?.production_run_id
    if (!productionRunId) return

    const outcome = await finishRunWhenStepsDone(container, String(productionRunId))
    if (outcome.result === "finished") {
      logger.info(`[tasks.task.updated] run ${productionRunId}: every step done, waiting for a count`)
    }
  } catch (e: any) {
    logger.warn(
      `[tasks.task.updated] could not finish the run of task ${data?.id}: ${e?.message || String(e)}`
    )
  }
}

export const config: SubscriberConfig = {
  event: "tasks.task.updated",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(productionRunTaskUpdatedHandler)
