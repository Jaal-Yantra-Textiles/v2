import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { Logger } from "@medusajs/types"
import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { sendPartnerProductionRunEmailWorkflow } from "../workflows/email/workflows/send-partner-production-run-email"
import {
  resolvePartnerProductionRunTemplateKey,
  type ProductionRunEmailAction,
} from "../workflows/email/workflows/partner-production-run-email-lib"
import { networkOnly } from "../lib/instance-profile"

/**
 * #576 slice B — email the owning partner's active admins when a production run
 * is completed or cancelled. Runs alongside the feed-only
 * production-run-notifications subscriber.
 *
 * #1574 adds `production_run.expiring`: the warning the inactivity sweep sends
 * BEFORE it cancels. Its payload carries the inactivity facts (how long idle,
 * when it will be cancelled) and an `idempotency_key`, because a sweep is
 * re-runnable and a partner must not be told once per operator run.
 *
 * partner_id may be absent from the event payload (the admin cancel route emits
 * production_run.cancelled without it) — the workflow resolves the partner from
 * the run itself. Best-effort: a missing template/partner is logged + skipped,
 * never thrown, so the lifecycle event handler is unaffected.
 */
async function productionRunPartnerEmailHandler({
  event,
  container,
}: SubscriberArgs<{
  id: string
  production_run_id?: string
  partner_id?: string
  action?: string
  notes?: string
  inactive_days?: number
  inactivity_window_days?: number
  days_until_cancel?: number
  cancel_on?: string
  last_activity_at?: string
  idempotency_key?: string
}>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER) as Logger
  const data = event.data
  if (!data) return

  const productionRunId = data.production_run_id || data.id
  if (!productionRunId) return

  // Derive the lifecycle action from the payload or the event suffix.
  const action = (data.action ||
    event.name?.split(".").pop() ||
    "") as ProductionRunEmailAction
  if (!resolvePartnerProductionRunTemplateKey(action)) {
    return
  }

  try {
    await sendPartnerProductionRunEmailWorkflow(container).run({
      input: {
        productionRunId,
        partnerId: data.partner_id,
        action,
        notes: data.notes,
        inactivity: {
          inactive_days: data.inactive_days,
          window_days: data.inactivity_window_days,
          days_until_cancel: data.days_until_cancel,
          cancel_on: data.cancel_on,
          last_activity_at: data.last_activity_at,
        },
        idempotencyKey: data.idempotency_key,
      },
    })
  } catch (e: any) {
    logger.warn(
      `[production_run.${action}] Partner email failed for run ${productionRunId}: ${e?.message || e}`
    )
  }
}

export const config: SubscriberConfig = {
  event: [
    "production_run.completed",
    "production_run.cancelled",
    "production_run.expiring",
  ],
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(productionRunPartnerEmailHandler)
