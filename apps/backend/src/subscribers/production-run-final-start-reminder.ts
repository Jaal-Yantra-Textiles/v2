import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { networkOnly } from "../lib/instance-profile"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { sendFinalStartReminder } from "../workflows/production-runs/lib/final-start-reminder"

/**
 * #1232 — sends the one final reminder for a run accepted and never started.
 * Sent from code rather than the visual flow, so the live flow stays as it is.
 * The timeline says what happened, including when WhatsApp did not take it.
 */
async function productionRunFinalStartReminder({
  event,
  container,
}: SubscriberArgs<{ production_run_id?: string; partner_id?: string }>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const runId = event.data?.production_run_id
  const partnerId = event.data?.partner_id
  if (!runId || !partnerId) return

  let sent = false
  let reason: string | null = null
  let runIds: string[] = []
  try {
    const outcome = await sendFinalStartReminder(container, { production_run_id: runId, partner_id: partnerId })
    sent = outcome.sent
    runIds = outcome.run_ids
    if (!outcome.sent) reason = outcome.reason
  } catch (e: any) {
    reason = String(e?.message ?? e)
  }

  if (!sent) {
    logger.warn(`[final-start-reminder] ${runId} → ${partnerId}: not sent on WhatsApp (${reason})`)
    // Already heard, or nothing left to ask: not a failure to put on record.
    if (["already_notified", "not_waiting_to_start", "reminders_paused"].includes(String(reason))) return
  }

  try {
    const service: any = container.resolve(PRODUCTION_RUNS_MODULE)
    await service.createProductionRunActivities(
      (sent ? runIds : [runId]).map((id) => ({
        production_run_id: id,
        activity_type: sent ? "reminder_sent" : "system",
        kind: "not_started_final",
        actor_type: "scheduled_flow",
        partner_id: partnerId,
        channel: "whatsapp",
        summary: sent
          ? "Final reminder sent: not started"
          : "Final reminder could not go out on WhatsApp: not started",
        payload: sent ? null : { reason },
        occurred_at: new Date(),
      }))
    )
  } catch (e: any) {
    logger.error(`[final-start-reminder] timeline row failed for ${runId}: ${e?.message}`)
  }
}

export const config: SubscriberConfig = {
  event: "production_run.reminder_final",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(productionRunFinalStartReminder)
