/**
 * #3095 — retention: part of a run payout HELD until quality is known.
 *
 * Founder, 2026-12-27: rework first; hold a share of each run payout (15% for
 * every maker until staff mark them trusted, 0% then); release it after 14
 * days if no maker-fault failure is still open; a failure settled against the
 * maker comes off the held part first, and anything beyond is recorded as
 * owed (an Open partner credit) for staff to apply or write off.
 *
 * ## Why the held part is its own payout with a `retention` line
 *
 * Approval is per payout, and the two parts are approved at different times —
 * so they must be two payouts. The run-claim guards count a line's quantity
 * against what the run may be billed for; a second line naming the run would
 * either be refused as an over-claim or (with no quantity) consume the run
 * "wholly". So the held line names NO run and NO design: the pay-now line
 * alone claims the pieces, exactly as a payout without retention would. The
 * held payout is tied to its run by typed columns (`held_for_run_id`,
 * `hold_reason`, `held_until`), and this file is its guard — the same shape
 * as `dropship` and `store_sale` lines, which also sit outside the run guards
 * and carry their own.
 *
 * Everything here is PURE: no container, no DB.
 */

/** 1500 bps = 15%. */
export const resolveRetentionBps = (
  partnerBps: number | string | null | undefined,
  policyDefaultBps: number
): number => {
  if (partnerBps !== null && partnerBps !== undefined && String(partnerBps).trim() !== "") {
    const n = Number(partnerBps)
    if (Number.isInteger(n) && n >= 0 && n <= 10000) return n
  }
  return policyDefaultBps
}

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * Split a run payout into what is paid now and what is held. The two always
 * sum to the amount exactly: held is rounded to paise, pay-now is the rest.
 */
export const splitRetention = (
  amount: number,
  bps: number
): { pay_now: number; held: number } => {
  const total = round2(Number(amount) || 0)
  if (!(total > 0) || !(bps > 0)) return { pay_now: total, held: 0 }
  const held = round2((total * Math.min(bps, 10000)) / 10000)
  return { pay_now: round2(total - held), held }
}

export type RunForRetention = {
  quantity?: number | string | null
  partner_cost_estimate?: number | string | null
  cost_type?: string | null
  fixed_pay?: number | string | null
  metadata?: Record<string, any> | null
}

/**
 * The per-piece rate a failed piece costs, frozen when the failure is
 * recorded (founder 2026-12-27): the run's agreed per-piece rate; for a run
 * costed as a total, the total ÷ pieces ORDERED. Null when the run carries no
 * usable price — a failure is still recorded, but costs nothing until a price
 * exists (it is never guessed).
 */
export const failurePieceRate = (run: RunForRetention | null | undefined): number | null => {
  const cost = Number(run?.partner_cost_estimate)
  if (!Number.isFinite(cost) || cost <= 0) return null
  if (String(run?.cost_type || "total") === "per_unit") return round2(cost)
  const ordered = Number(run?.quantity)
  if (!Number.isFinite(ordered) || ordered <= 0) return null
  return round2(Math.max(0, cost - (Number(run?.fixed_pay) || 0)) / ordered)
}

/**
 * Whether retention applies to a run at all. Not for a producer's maker job
 * (the producer's own quality check already holds that payout, #2753) and not
 * for a dye job (its checks hold its payout) — holding those twice would make
 * the maker wait on two clocks for one question.
 */
export const retentionAppliesToRun = (run: RunForRetention | null | undefined): boolean => {
  const meta = run?.metadata || {}
  if (meta?.purchase_bill_job_id) return false
  if (meta?.dye_job) return false
  return true
}

/**
 * Where a settled failure's cost comes from: the held part first, the rest
 * owed. Never takes more than is held; never a negative figure.
 */
export const allocateDeduction = (
  cost: number,
  heldRemaining: number
): { from_held: number; to_credit: number } => {
  const c = round2(Math.max(0, Number(cost) || 0))
  const h = round2(Math.max(0, Number(heldRemaining) || 0))
  const from_held = round2(Math.min(c, h))
  return { from_held, to_credit: round2(c - from_held) }
}

export type HeldPayoutLike = {
  hold_reason?: string | null
  held_until?: Date | string | null
}

export type FailureLike = { status?: string | null; fault?: string | null }

/** A failure that still decides the held money: maker's fault, not yet settled. */
export const isBlockingFailure = (f: FailureLike) =>
  String(f?.fault) === "maker" && (f?.status === "open" || f?.status === "rework")

export type HeldPayoutBlock = "held_until_not_reached" | "quality_failure_open" | null

/**
 * Why a held payout may not be approved yet, or null. Not before its date,
 * and not while a maker-fault failure on the run is open or in rework — that
 * failure may yet take money from this very payout.
 */
export const heldPayoutBlock = (
  submission: HeldPayoutLike | null | undefined,
  failures: FailureLike[] | null | undefined,
  now: Date = new Date()
): HeldPayoutBlock => {
  if (!submission || submission.hold_reason !== "retention") return null
  if ((failures || []).some(isBlockingFailure)) return "quality_failure_open"
  const until = submission.held_until ? new Date(submission.held_until) : null
  if (until && !Number.isNaN(until.getTime()) && until.getTime() > now.getTime()) {
    return "held_until_not_reached"
  }
  return null
}

export const HELD_PAYOUT_BLOCK_MESSAGE: Record<Exclude<HeldPayoutBlock, null>, string> = {
  held_until_not_reached:
    "it is the held part of a run payout and its hold has not ended yet",
  quality_failure_open:
    "a quality failure that is the maker's fault is still open or in rework on this run, and it may take money from this held part",
}

/** Days → a date that many days after `from`. */
export const heldUntilFrom = (from: Date, holdDays: number): Date =>
  new Date(from.getTime() + Math.max(0, holdDays) * 24 * 60 * 60 * 1000)
