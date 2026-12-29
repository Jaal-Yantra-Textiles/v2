import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { partnerNameOf, resolveRunNoticeContext, runNoticeData } from "../lib/run-notice-context"
import { networkOnly } from "../lib/instance-profile"

/**
 * Delivers production-run escalations to a human (#1279).
 *
 * Both top rungs of the reminder ladder used to end in silence:
 *
 *   sent_to_partner → reminders → cap → awaiting_reassignment → nothing
 *   accepted        → reminders → cap → "escalated to admin"  → an activity row
 *
 * The second one is the subtle failure. `production_run.reminder_escalated`
 * has existed since #1093 and its only consumer was
 * `production-run-activity-recorder.ts`, which writes a timeline row labelled
 * "Reminder cap reached — escalated to admin". Nobody reads a timeline row.
 * The event named an audience it never reached.
 *
 * This subscriber is that audience. It is the ONLY thing standing between an
 * escalation and nobody hearing it, so it is deliberately dumb: read the run,
 * compose a sentence a human can act on, post it to the admin feed. No
 * decisions, no writes to the run.
 *
 * ⚠️ The two escalations are NOT the same message and must not be merged:
 *   - `reminder_escalated`: the partner accepted and then went quiet. The
 *     partner still holds the work; the ask is "chase them".
 *   - `reminder_awaiting_reassignment`: the run is parked and has NO partner.
 *     Nothing will move it without a human choosing one; the ask is
 *     "re-dispatch it". This is the one that let six runs sit for months.
 */

type EscalationEvent =
  | "production_run.reminder_escalated"
  | "production_run.reminder_awaiting_reassignment"

async function productionRunEscalationNotifier({
  event,
  container,
}: SubscriberArgs<Record<string, any>>) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const name = event.name as EscalationEvent
  const runId = event.data?.production_run_id

  if (!runId) {
    return
  }

  try {
    // Names + link, not a bare run id (2026-12-19): see run-notice-context.ts.
    const ctx = await resolveRunNoticeContext(container, runId)

    let title: string
    let description: string

    if (name === "production_run.reminder_awaiting_reassignment") {
      const days = event.data?.parked_days
      const parkedFor =
        typeof days === "number" && days > 0
          ? ` It has been parked for ${days} day${days === 1 ? "" : "s"}.`
          : ""
      const previous = event.data?.previous_partner_id
        ? (await partnerNameOf(container, event.data.previous_partner_id)) ??
          event.data.previous_partner_id
        : null
      const from = previous ? ` It was previously with ${previous}.` : ""

      title = `Run parked, needs a partner: ${ctx.designName ?? runId}${
        typeof days === "number" && days > 0 ? ` (${days}d)` : ""
      }`
      description =
        `${ctx.label} is waiting for a new partner and has no partner assigned.${parkedFor}${from} ` +
        `Nothing will move it automatically — re-dispatch it from the run page, ` +
        `or via POST /admin/production-runs/redispatch-parked. ` +
        `This repeats weekly until the run leaves the parked state.`
    } else {
      const who = ctx.partnerName ?? "its partner"
      title = `Run stalled: ${ctx.designName ?? runId}${
        ctx.partnerName ? ` (${ctx.partnerName})` : ""
      }`
      description =
        `${ctx.designName ?? `Run ${runId}`}${
          ctx.quantity != null ? ` (${ctx.quantity} pcs)` : ""
        } was accepted by ${who} and then stopped moving. ` +
        (event.data?.reminder_kind === "idle"
          ? `They are still reminded every 3 days until it moves. `
          : event.data?.reminder_kind === "not_started"
            ? `They get one final reminder, and none after it. `
            : `The reminders have run out, so no more will be sent. `) +
        `${ctx.partnerName ?? "The partner"} still holds the work: chase them, or reassign the run if they have dropped it.`
    }

    logger.warn(`[run-escalation] ${title} — ${description}`)

    // Best-effort: a notification-provider outage must not lose the log line
    // above, which is the fallback record that an escalation happened at all.
    try {
      const notificationService: any = container.resolve(Modules.NOTIFICATION)
      await notificationService.createNotifications({
        to: "",
        channel: "feed",
        template: "admin-ui",
        data: runNoticeData(ctx, title, description),
      })
    } catch (e: any) {
      logger.warn(
        `[run-escalation] Could not post the admin notification for ${runId}: ${e?.message}`
      )
    }
  } catch (e: any) {
    // Never throw out of a subscriber — a failed notification must not retry
    // the event and re-escalate.
    logger.error(`[run-escalation] Error handling ${name} for ${runId}: ${e?.message}`)
  }
}

export const config: SubscriberConfig = {
  event: [
    "production_run.reminder_escalated",
    "production_run.reminder_awaiting_reassignment",
  ],
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(productionRunEscalationNotifier)
