import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { DESIGN_PHOTO_FIELDS, firstDesignPhoto, usableWhatsAppPhoto } from "../../../lib/design-photo"
import { createPartnerNotification } from "../../../lib/notifications/create-partner-notification"
import { PRODUCTION_RUNS_MODULE } from "../../../modules/production_runs"
import type ProductionRunService from "../../../modules/production_runs/service"
import { TEMPLATE_NAMES } from "../../../scripts/whatsapp-templates/partner-run-templates"
import { sendPartnerText, type PartnerTextOutcome } from "../../whatsapp/send-partner-text"
import { reminderPauseOf } from "./reminder-pause"
import { classifyPartnerReminderKind, findRunBundle, runReference, workOrderOfRun, type BundleRun } from "./run-bundle"

/**
 * #1232 — the last word on a run that was accepted and never started.
 *
 * Founder, 2026-12-29: after the two ordinary reminders, ONE final reminder in
 * natural language, then nothing more. It asks for the start as a matter of
 * keeping the record of accepted work right. It never mentions payment or
 * giving the work to someone else.
 */

const JOIN = {
  english: { and: "and", more: (n: number) => `${n} more design${n === 1 ? "" : "s"}` },
  hinglish: { and: "aur", more: (n: number) => `${n} aur design` },
  devanagari: { and: "और", more: (n: number) => `${n} और डिज़ाइन` },
} as const
type Language = keyof typeof JOIN

const MAX_NAMED = 5
const langOf = (language: string): Language => (language in JOIN ? (language as Language) : "english")

/** PURE. "Kurta", "Kurta and Top", "A, B, C, D, E and 4 more designs". */
export function designList(names: string[], language: string): string {
  const { and, more } = JOIN[langOf(language)]
  const all = names.map((n) => n.replace(/\s+/g, " ").trim()).filter(Boolean)
  if (!all.length) return "Design"
  const parts = all.length > MAX_NAMED ? [...all.slice(0, MAX_NAMED), more(all.length - MAX_NAMED)] : all
  if (parts.length === 1) return parts[0]
  return `${parts.slice(0, -1).join(", ")} ${and} ${parts[parts.length - 1]}`
}

/** PURE. The message, in the language the partner chose. `reference` is "order #5017". */
export function composeFinalStartReminder(facts: {
  greet_name: string
  designs: string[]
  reference: string
  language: string
}): string {
  const list = `${designList(facts.designs, facts.language)} (${facts.reference})`
  switch (langOf(facts.language)) {
    case "hinglish":
      return (
        `Namaste ${facts.greet_name} ji, aapne ${list} ka kaam accept kiya tha. ` +
        `Kripya isko shuru kar lijiye, taaki accept kiye kaam ka record sahi rahe.`
      )
    case "devanagari":
      return (
        `नमस्ते ${facts.greet_name} जी, आपने ${list} का काम स्वीकार किया था। ` +
        `कृपया इसे शुरू कर लीजिए, ताकि स्वीकार किए गए काम का रिकॉर्ड सही रहे।`
      )
    default:
      return (
        `Hello ${facts.greet_name}, you accepted the work on ${list}. ` +
        `Please start it, so our record of accepted work stays correct.`
      )
  }
}

/** PURE. Accepted by THIS partner, not started, still theirs to start. */
export const isWaitingToStart = (run: any, partnerId: string): boolean =>
  !!run &&
  run.partner_id === partnerId &&
  !!run.accepted_at &&
  !run.started_at &&
  ["in_progress", "sent_to_partner", "approved"].includes(String(run.status))

export type FinalReminderOutcome = PartnerTextOutcome & { run_ids: string[] }

/**
 * Send it, once per work order and partner — so a bundle hears once, whichever
 * of its designs gets there first, and a replayed event hears nothing. A new
 * maker given the run later has a reminder cycle, and a final word, of their own.
 *
 * Everything is read again here: the partner may have started the run, or it
 * may have been cancelled or moved, since the reminder flow listed it.
 */
export async function sendFinalStartReminder(
  container: any,
  input: { production_run_id: string; partner_id: string }
): Promise<FinalReminderOutcome> {
  const { production_run_id: runId, partner_id: partnerId } = input
  const service = container.resolve(PRODUCTION_RUNS_MODULE) as ProductionRunService
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const reference = await runReference(container, runId)
  const locking: any = container.resolve(Modules.LOCKING)

  // Not caught: without the work order we cannot tell whether its bundle has
  // already heard, and silence is the safer mistake.
  const workOrderId = await workOrderOfRun(container, runId)
  const scope = workOrderId ?? runId

  return locking.execute(`final-start-reminder:${scope}:${partnerId}`, async () => {
    const run: any = await service.retrieveProductionRun(runId).catch(() => null)
    if (!isWaitingToStart(run, partnerId)) return { sent: false, reason: "not_waiting_to_start", run_ids: [] }
    if (reminderPauseOf(run)) return { sent: false, reason: "reminders_paused", run_ids: [] }

    const bundle = await findRunBundle(container, runId, partnerId)
    const due: Array<BundleRun | any> = (bundle?.runs ?? [run]).filter(
      (r) =>
        r.id === runId ||
        (isWaitingToStart(r, partnerId) && classifyPartnerReminderKind(r) === "not_started" && !reminderPauseOf(r))
    )
    due.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || a.id.localeCompare(b.id))

    const designIds = [...new Set(due.map((r) => r.design_id).filter(Boolean))]
    const { data: designs } = designIds.length
      ? await query.graph({ entity: "design", fields: ["id", "name", ...DESIGN_PHOTO_FIELDS], filters: { id: designIds } })
      : { data: [] }
    const nameOf = new Map<string, string>((designs ?? []).map((d: any) => [d.id, d.name]))
    const names = [...new Set(due.map((r) => nameOf.get(r.design_id) || r.snapshot?.design?.name || "Design"))] as string[]
    const runIds = due.map((r) => r.id as string)
    // One design: show it. For several, one picture would point at the wrong
    // ones; "kaunsa?" lists them (`which-run.ts`).
    const photo = designIds.length === 1 ? await usableWhatsAppPhoto(firstDesignPhoto(designs?.[0])) : null

    // The app's bell and push, as the ordinary reminders have. Same key, same
    // row: it does not ring twice.
    await createPartnerNotification(container, {
      partner_id: partnerId,
      title: "A run you accepted hasn't started",
      description: "Please start it, so our record of accepted work stays correct.",
      url: bundle ? `/orders/${bundle.work_order_id}` : `/production-runs/${runId}`,
      resource_type: bundle ? "order" : "production_run",
      resource_id: bundle ? bundle.work_order_id : runId,
      trigger_type: "production_run.reminder_final",
      idempotency_key: `reminder-final:${scope}:${partnerId}`,
      data: { production_run_id: runId, reminder_kind: "not_started" },
    })

    const outcome = await sendPartnerText(container, {
      partner_id: partnerId,
      context_type: workOrderId ? "work_order" : "production_run",
      context_id: `${scope}:final_start:${partnerId}`,
      compose: ({ greet_name, language }) => composeFinalStartReminder({ greet_name, designs: names, reference, language }),
      image: photo ? { url: photo, template: TEMPLATE_NAMES.RUN_FINAL_START_REMINDER_PHOTO } : undefined,
      // Its own approved words outside the 24-hour window, never the general carrier.
      template: {
        name: TEMPLATE_NAMES.RUN_FINAL_START_REMINDER,
        parameters: ({ greet_name, template_language }) => [
          greet_name,
          `${designList(names, template_language === "hi" ? "hinglish" : "english")} (${reference})`,
        ],
      },
    })
    return { ...outcome, run_ids: runIds }
  })
}
