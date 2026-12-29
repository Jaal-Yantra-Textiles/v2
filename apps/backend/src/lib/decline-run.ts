import { MedusaError } from "@medusajs/framework/utils"

import { PRODUCTION_POLICY_MODULE } from "../modules/production_policy"
import { reassignProductionRunWorkflow } from "../workflows/production-runs/reassign-production-run"
import { cleanWorkMessage } from "./work-message-text"

/**
 * A maker turns a job down and says why (founder, 2026-12-29): one of a short
 * list, plus their own words. The portal, the API, the assistant and WhatsApp
 * all come through here, and the producer reads the reason.
 *
 * Phone apps from before this send no reason at all. They still work: the
 * decline is recorded as "no reason given (older app)".
 */
export const DECLINE_REASONS = ["capacity", "materials_unavailable", "scheduling_conflict", "other"] as const
export type DeclineReason = (typeof DECLINE_REASONS)[number]

export const NO_REASON_GIVEN = "no reason given (older app)"
export const DECLINE_NOTES_MAX = 500

/** As staff read it on the run. Also how the reason is read back, so never reword one without the other. */
export const DECLINE_REASON_LABELS: Record<DeclineReason, string> = {
  capacity: "No capacity / unavailable",
  materials_unavailable: "Required materials unavailable",
  scheduling_conflict: "Scheduling conflict",
  other: "Other",
}

/** As the producer reads it. */
const FOR_PRODUCER: Record<DeclineReason, string> = {
  capacity: "No time or people for it now",
  materials_unavailable: "Can't get the material",
  scheduling_conflict: "Can't make it by the date",
  other: "",
}

export type Decline = { reason: DeclineReason | null; notes: string | null }

const bad = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)

/** PURE: what was sent, or a refusal saying what is missing. No `reason` at all is an older app. */
export function readDecline(body: { reason?: unknown; notes?: unknown } | null | undefined): Decline {
  const typed = typeof body?.notes === "string" ? body.notes.trim().slice(0, DECLINE_NOTES_MAX) : ""
  if (body?.reason === undefined || body?.reason === null) return { reason: null, notes: typed || null }
  const reason = body.reason as DeclineReason
  if (!DECLINE_REASONS.includes(reason)) {
    throw bad(`Say why you can't take the job. Invalid reason. Allowed: ${DECLINE_REASONS.join(", ")}`)
  }
  // The producer reads these words, so the rules of a message to them apply.
  const notes = typed ? cleanWorkMessage(typed) : null
  if (reason === "other" && !notes) throw bad("Say in a few words why you can't take the job.")
  return { reason, notes }
}

/** PURE: the line kept on the run (`cancelled_reason`), which staff read. */
export const declineLine = ({ reason, notes }: Decline): string =>
  `Declined by partner (${reason ? DECLINE_REASON_LABELS[reason] : NO_REASON_GIVEN})${notes ? `: ${notes}` : ""}`

/** PURE: the reason as the producer reads it, from the line on the run. Null when the run was not declined. */
export function declineReasonForProducer(line: string | null | undefined): string | null {
  const m = /^Declined by partner \((no reason given \(older app\)|[^)]*)\)(?::\s*([\s\S]+))?$/.exec(String(line ?? ""))
  if (!m) return null
  const reason = DECLINE_REASONS.find((r) => DECLINE_REASON_LABELS[r] === m[1])
  let words: string | null = null
  try {
    words = m[2] ? cleanWorkMessage(m[2]) : null
  } catch {
    /* A phone number or a link from an older app: staff see it, the producer does not. */
  }
  return [reason ? FOR_PRODUCER[reason] : "No reason given", words].filter(Boolean).join(". ") || null
}

/** Takes the job off its maker. The caller has checked that it is theirs. */
export async function declineRun(container: any, run: any, partnerId: string, decline: Decline) {
  await container.resolve(PRODUCTION_POLICY_MODULE).assertCanDecline(run)
  await reassignProductionRunWorkflow(container).run({
    input: {
      production_run_id: run.id,
      partner_id: partnerId,
      source: "decline",
      composed_reason: declineLine(decline),
      reason: decline.reason ?? "not_given",
      notes: decline.notes ?? undefined,
    },
  })
}
