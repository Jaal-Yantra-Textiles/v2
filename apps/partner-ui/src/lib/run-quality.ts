import type { RunQuality } from "../hooks/api/partner-run-quality"

/** One line in the list of what did not pass, from a producer's check or a counted failure. */
export type QualityRow = {
  id: string
  /** Pieces, when they were counted; a producer's check is on the whole job. */
  quantity: number | null
  text: string
  photos: string[]
  state: "open" | "rework" | "reworked" | "deducted" | "waived" | "not_maker" | "money_back" | "partial_credit"
  color: "grey" | "green" | "orange" | "red"
  created_at: string
  /** Who counted them, when it was not the check itself. */
  by: "jyt" | "producer" | "maker" | null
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
}

const photosOf = (p: unknown): string[] => (Array.isArray(p) ? p.filter((x): x is string => typeof x === "string") : [])

/** Newest first. Only the latest rework can still be open: earlier ones came back. */
export const qualityRows = (q: RunQuality): QualityRow[] => {
  const failed = (q.job?.checks ?? []).filter((c) => c.result === "failed")
  const fromChecks = failed.map((c, i): QualityRow => {
    const open = i === failed.length - 1 && q.job?.state === "rework"
    const state = c.outcome === "rework" ? (open ? "rework" : "reworked") : c.outcome ?? "open"
    return {
      id: c.id,
      quantity: null,
      text: c.notes ?? "",
      photos: photosOf(c.photos),
      state,
      color: COLOR[state],
      created_at: c.created_at,
      by: null,
    }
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

/**
 * Nothing to say yet → no section. A maker's pay always waits for the check, so
 * before they finish (`with_maker`) that alone is not worth a section.
 */
export const showQuality = (q: RunQuality): boolean => {
  if (q.count > 0 || (q.job?.checks ?? []).some((c) => c.result === "failed")) return true
  if (q.viewer === "producer") return q.job?.state === "awaiting_check" || !!q.report?.open
  return !!q.pay_hold && q.job?.state !== "with_maker" && q.job?.state !== "awaiting_payment"
}

/** A whole number of pieces, never more than are left to report. */
export const failedCountOk = (value: string, left: number): boolean => {
  const n = Number(value)
  return value.trim() !== "" && Number.isInteger(n) && n >= 1 && n <= left
}
