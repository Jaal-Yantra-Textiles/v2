import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import type ProductionRunService from "../modules/production_runs/service"
import { TEMPLATE_NAMES } from "../scripts/whatsapp-templates/partner-run-templates"
import { createPartnerNotification } from "../lib/notifications/create-partner-notification"
import { networkOnly } from "../lib/instance-profile"

/**
 * Records every `production_run.*` event we care about as a first-class
 * `production_run_activity` row so the run timeline can be rendered without
 * stuffing arrays into `production_run.metadata`.
 *
 * Two activity types today:
 *   - lifecycle_event  — sent_to_partner / accepted / started / finished /
 *                         completed / cancelled
 *   - reminder_sent    — assignment_pending / not_started / idle
 *
 * For reminder events the row is written at event-emission time, before
 * the existing wildcard WhatsApp flow finishes the actual Meta send. The
 * row captures intent (we *attempted* a reminder); the actual delivery
 * status lives in `messaging_message` — correlate via context_id which
 * carries the per-day suffix `<run_id>:reminder:YYYY-MM-DD`.
 */

type EventName =
  | "production_run.sent_to_partner"
  | "production_run.sent_in_bundle"
  | "production_run.accepted"
  | "production_run.started"
  | "production_run.finished"
  | "production_run.completed"
  | "production_run.cancelled"
  | "production_run.reminder_assignment_pending"
  | "production_run.reminder_not_started"
  | "production_run.reminder_idle"
  | "production_run.reminder_in_bundle"

type ReminderKind = "assignment_pending" | "not_started" | "idle"

const REMINDER_TEMPLATE_BY_KIND: Record<ReminderKind, string> = {
  assignment_pending: TEMPLATE_NAMES.RUN_REMINDER_PENDING,
  not_started: TEMPLATE_NAMES.RUN_REMINDER_NOT_STARTED,
  idle: TEMPLATE_NAMES.RUN_REMINDER_IDLE,
}

const REMINDER_SUMMARY_BY_KIND: Record<ReminderKind, string> = {
  assignment_pending: "Reminder sent: assignment pending",
  not_started: "Reminder sent: not started",
  idle: "Reminder sent: in-progress run idle",
}

// The push title a partner sees on their lock screen — action-shaped, not
// audit-shaped (the summary above is the audit wording for the timeline).
const REMINDER_PUSH_TITLE_BY_KIND: Record<ReminderKind, string> = {
  assignment_pending: "New work is waiting for you",
  not_started: "A run you accepted hasn't started",
  idle: "Your run has been quiet",
}

const LIFECYCLE_SUMMARY_BY_KIND: Record<string, string> = {
  sent_to_partner: "Run sent to partner",
  accepted: "Partner accepted the run",
  started: "Partner started the run",
  finished: "Partner marked the run finished",
  completed: "Run completed",
  cancelled: "Run cancelled",
}

// #1093 — reminder escalations. `reminder_escalated` is handled here (not the
// reminder_* branch) because it isn't a real send — it's the cap-reached
// admin escalation for an already-accepted run.
const ESCALATION_SUMMARY_BY_EVENT: Record<string, string> = {
  "production_run.reassignment_needed": "Run queued for reassignment",
  "production_run.reminder_escalated": "Reminder cap reached — escalated to admin",
  // #1228 — the cap spent a retry instead of parking the run, and the manual
  // assignment that pulls a parked run back out.
  // Nothing is sent on this path: emit-production-run-reminder only resets
  // the count, and the next scheduled run sends reminder 1 again. It used to
  // say "re-sent", which read as a message that never went out (2026-10-09).
  "production_run.reminder_retried_same_partner":
    "Reminder cap reached — reminders restart for the same partner (nothing sent now)",
  "production_run.partner_assigned": "Partner assigned by admin",
}

async function productionRunActivityRecorder({
  event,
  container,
}: SubscriberArgs<Record<string, any>>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const eventName = event.name as EventName
  const eventData = (event.data || {}) as Record<string, any>

  const productionRunId =
    eventData.production_run_id ||
    eventData.id ||
    eventData.production_run?.id ||
    null

  if (!productionRunId) {
    return
  }
  // #2500 — the bundle's message could not go out, so each design was re-sent
  // the per-run WhatsApp. Its `sent_in_bundle` row is already on the timeline.
  if (eventData.bundle_fallback === true) {
    return
  }

  const partnerId = eventData.partner_id || eventData.production_run?.partner_id || null
  const occurredAt = new Date()

  let activityType: "reminder_sent" | "lifecycle_event"
  let kind: string
  let summary: string
  let templateName: string | null = null
  let payload: Record<string, any> | null = null

  if (ESCALATION_SUMMARY_BY_EVENT[eventName]) {
    // Reassignment / escalation — a lifecycle-style audit row (no send).
    activityType = "lifecycle_event"
    kind = eventName.replace("production_run.", "")
    summary = ESCALATION_SUMMARY_BY_EVENT[eventName]
    payload = {
      reminder_kind: eventData.reminder_kind ?? null,
      source: eventData.source ?? null,
      previous_partner_id: eventData.previous_partner_id ?? null,
      reason: eventData.reason ?? null,
    }
  } else if (eventName.startsWith("production_run.reminder_")) {
    // #2500 — a bundled design's reminder carries its kind in the payload; the
    // bundle sends one WhatsApp and one push, so this row pushes nothing.
    const reminderKind = (
      eventName === "production_run.reminder_in_bundle"
        ? eventData.reminder_kind
        : eventName.replace("production_run.reminder_", "")
    ) as ReminderKind
    if (!REMINDER_TEMPLATE_BY_KIND[reminderKind]) {
      return
    }
    activityType = "reminder_sent"
    kind = reminderKind
    summary = REMINDER_SUMMARY_BY_KIND[reminderKind]
    const inBundle = eventName === "production_run.reminder_in_bundle"
    // A bundled reminder goes out as the bundle's one message, not this template.
    templateName = inBundle ? null : REMINDER_TEMPLATE_BY_KIND[reminderKind]
    payload = {
      reminder_kind: reminderKind,
      design_id: eventData.design_id ?? null,
      ...(inBundle ? { in_bundle: true, work_order_id: eventData.work_order_id ?? null } : {}),
    }
  } else {
    // #2500 — a design dispatched as part of a bundle is still "sent to
    // partner" on its own timeline; only the partner's message is per bundle.
    const lifecycleKind =
      eventName === "production_run.sent_in_bundle"
        ? "sent_to_partner"
        : eventName.replace("production_run.", "")
    if (!LIFECYCLE_SUMMARY_BY_KIND[lifecycleKind]) {
      return
    }
    activityType = "lifecycle_event"
    kind = lifecycleKind
    summary = LIFECYCLE_SUMMARY_BY_KIND[lifecycleKind]
    payload = pickLifecyclePayload(eventData)
  }

  try {
    const service: ProductionRunService = container.resolve(PRODUCTION_RUNS_MODULE)

    await service.createProductionRunActivities({
      production_run_id: productionRunId,
      activity_type: activityType,
      kind,
      actor_type: activityType === "reminder_sent" ? "scheduled_flow" : "system",
      actor_id: null,
      partner_id: partnerId,
      channel: activityType === "reminder_sent" ? "whatsapp" : null,
      message_id: null,
      template_name: templateName,
      recipient: null,
      summary,
      payload,
      occurred_at: occurredAt,
    } as any)

    // Partner-facing reminders also land in the partner's notification bell
    // (GET /partners/notifications) — and, through the push twin the helper
    // creates, on the partner's phone. The WhatsApp reminder travels over
    // its own template flow; this is the in-app + APNs/FCN leg of the SAME
    // nudge, so a partner without WhatsApp open still hears it. Escalations
    // and reassignment events are admin-facing — partnerId is null there,
    // and createPartnerNotification refuses a null partner anyway.
    if (activityType === "reminder_sent" && partnerId && eventName !== "production_run.reminder_in_bundle") {
      await createPartnerNotification(container, {
        partner_id: partnerId,
        title: REMINDER_PUSH_TITLE_BY_KIND[kind as ReminderKind] ?? summary,
        description: summary,
        url: `/production-runs/${productionRunId}`,
        resource_type: "production_run",
        resource_id: productionRunId,
        trigger_type: eventName,
        data: {
          production_run_id: productionRunId,
          design_id: eventData.design_id ?? null,
          reminder_kind: kind,
        },
      })
    }
  } catch (e: any) {
    logger.error(
      `[production-run-activity-recorder] failed to write activity for ${eventName} run=${productionRunId}: ${e?.message}`
    )
  }
}

function pickLifecyclePayload(data: Record<string, any>): Record<string, any> | null {
  const out: Record<string, any> = {}
  const keep = [
    "design_id",
    "produced_quantity",
    "rejected_quantity",
    "rejection_reason",
    "notes",
    "reason",
    "cancelled_reason",
  ]
  for (const k of keep) {
    if (data[k] !== undefined && data[k] !== null) {
      out[k] = data[k]
    }
  }
  return Object.keys(out).length ? out : null
}

export const config: SubscriberConfig = {
  event: [
    "production_run.sent_to_partner",
    "production_run.sent_in_bundle",
    "production_run.accepted",
    "production_run.started",
    "production_run.finished",
    "production_run.completed",
    "production_run.cancelled",
    "production_run.reminder_assignment_pending",
    "production_run.reminder_not_started",
    "production_run.reminder_idle",
    "production_run.reminder_in_bundle",
    // #1093 — reminder cap escalations.
    "production_run.reassignment_needed",
    "production_run.reminder_escalated",
    // #1228 — same-partner retry + manual assignment.
    "production_run.reminder_retried_same_partner",
    "production_run.partner_assigned",
  ],
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(productionRunActivityRecorder)
