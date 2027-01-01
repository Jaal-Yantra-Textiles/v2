import type { RunJobCheck, RunQuality } from "../hooks/api/partner-run-quality"

/** One line in the list of what did not pass, from a producer's check or a counted failure. */
export type QualityRow = {
  id: string
  /** Pieces, when they were counted; a producer's check is on the whole job. */
  quantity: number | null
  text: string
  photos: string[]
  state: "open" | "rework" | "reworked" | "deducted" | "waived" | "not_maker" | "money_back" | "partial_credit" | "asked_maker" | "with_jyt"
  color: "grey" | "green" | "orange" | "red"
  created_at: string
  /** Who counted them, when it was not the check itself. */
  by: "jyt" | "producer" | "maker" | null
  /** A sample in several fabrics: the ones this is about, and what the producer wants for them. */
  fabrics?: string[]
  remedy?: "redo" | "credit" | null
  /** A failed sample: what the maker answered and what JYT decided. */
  fault?: { answer: RunJobCheck["fault_answer"]; note: string | null; decision: RunJobCheck["fault_decision"]; reason: string | null }
}

const COLOR: Record<QualityRow["state"], QualityRow["color"]> = {
  open: "orange",
  rework: "orange",
  reworked: "green",
  deducted: "red",
  waived: "grey",
  not_maker: "grey",
  money_back: "red",
  partial_credit: "red",
  asked_maker: "orange",
  with_jyt: "orange",
}

const photosOf = (p: unknown): string[] => (Array.isArray(p) ? p.filter((x): x is string => typeof x === "string") : [])

/** Newest first. Only the latest rework can still be open: earlier ones came back. */
export const qualityRows = (q: RunQuality): QualityRow[] => {
  const failed = (q.job?.checks ?? []).filter((c) => c.result === "failed")
  // Settled as the maker's mistake, the same failure is written once more as the rework: one line for both.
  const settled = (c: RunJobCheck) => c.outcome === "asked_maker" && (c.fault_answer === "agreed" || c.fault_decision === "maker")
  const faultOf = (c: RunJobCheck | undefined) =>
    c && (c.fault_answer || c.fault_decision)
      ? { fault: { answer: c.fault_answer ?? null, note: c.fault_answer_note ?? null, decision: c.fault_decision ?? null, reason: c.fault_decision_reason ?? null } }
      : {}
  const fromChecks = failed.flatMap((c, i): QualityRow[] => {
    const next = failed[i + 1]
    if (settled(c) && next && next.outcome !== "asked_maker") return []
    const asked = i > 0 && settled(failed[i - 1]) && c.outcome !== "asked_maker" ? failed[i - 1] : c
    const open = i === failed.length - 1 && q.job?.state === "rework"
    const state =
      c.outcome === "rework"
        ? open ? "rework" : "reworked"
        : c.outcome === "asked_maker"
          ? c.fault_decision === "not_maker"
            ? "not_maker"
            : settled(c)
              ? "open"
              : c.fault_answer === "disagreed" || c.fault_answer === "no_answer"
              ? "with_jyt"
              : "asked_maker"
          : c.outcome ?? "open"
    return [{
      id: c.id,
      quantity: null,
      text: c.notes ?? "",
      photos: photosOf(c.photos),
      state,
      color: COLOR[state],
      created_at: c.created_at,
      by: null,
      ...(c.failed_fabrics?.length ? { fabrics: c.failed_fabrics, remedy: c.failed_remedy ?? "redo" } : {}),
      ...faultOf(asked),
    }]
  })
  const fromFailures = q.quality_failures.map((f): QualityRow => {
    const state = f.fault === "not_maker" ? "not_maker" : f.status
    return {
      id: f.id,
      quantity: Number(f.quantity),
      text: [f.reason, f.notes].filter(Boolean).join("\n"),
      photos: photosOf(f.photos),
      state,
      color: COLOR[state],
      created_at: f.created_at,
      by: f.reported_by ?? null,
    }
  })
  return [...fromChecks, ...fromFailures].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
}

/** The maker's task to redo the pieces, while it is open. */
export const openReworkTaskId = (q: RunQuality): string | null => {
  const id =
    q.job?.state === "rework"
      ? q.job.rework_task_id
      : q.quality_failures.find((f) => f.status === "rework" && f.rework_task_id)?.rework_task_id
  // "claiming" is written while the task is being made.
  return id && id !== "claiming" ? id : null
}

/** The maker is asked now: was the failed sample their mistake? */
export const canAnswerFault = (q: RunQuality): boolean => q.viewer === "maker" && q.job?.state === "fault_asked"

/**
 * Nothing to say yet → no section. A maker's pay always waits for the check, so
 * before they finish (`with_maker`) that alone is not worth a section.
 */
export const showQuality = (q: RunQuality): boolean => {
  if (q.count > 0 || (q.job?.checks ?? []).some((c) => c.result === "failed")) return true
  if (q.viewer === "producer") return q.job?.state === "awaiting_check" || !!q.report?.open || !!q.job?.inspection?.waiting_since || !!q.job?.inspection?.reports.length
  return !!q.pay_hold && q.job?.state !== "with_maker" && q.job?.state !== "awaiting_payment"
}

/** A whole number of pieces, never more than are left to report. */
export const failedCountOk = (value: string, left: number): boolean => {
  const n = Number(value)
  return value.trim() !== "" && Number.isInteger(n) && n >= 1 && n <= left
}
