import { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { notifyCustomerOfCompletedRun } from "../lib/run-completed-customer-notice"
import { networkOnly } from "../lib/instance-profile"

/**
 * "Production complete" email to the design's customer, on EVERY completion.
 *
 * This used to listen to `design.production_completed`, which only ticking the
 * last task emitted (nothing does now, #2274), so a run completed from
 * the admin or with the partner's Complete button told the customer nothing
 * (Sreeni's trouser, 2026-12-19). `production_run.completed` is emitted by all
 * of them; the rules on who hears what, and when, live in
 * notifyCustomerOfCompletedRun.
 */
async function designProductionCompletedHandler({
  event: { data },
  container,
}: SubscriberArgs<{ id?: string; production_run_id?: string }>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER) as any
  const runId = data?.production_run_id ?? data?.id
  if (!runId) return

  try {
    const result = await notifyCustomerOfCompletedRun(container, String(runId))
    if (result.status === "queued") {
      logger.info(`[production_run.completed] ${result.message} (run ${runId})`)
    }
  } catch (error) {
    logger.warn(
      `[production_run.completed] Customer email for run ${runId} failed: ${(error as any)?.message || error}`
    )
  }
}

export const config: SubscriberConfig = {
  event: "production_run.completed",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(designProductionCompletedHandler)
