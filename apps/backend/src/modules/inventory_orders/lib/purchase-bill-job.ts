/**
 * #2753 QC — when a maker's job lets money move. PURE.
 *
 * Founder, 2026-12-05: the producer's BALANCE becomes payable only after the
 * producer has checked the maker's finished work (a "Maker job quality check"
 * task), and the maker is paid only once the producer's bill is paid in full.
 * The deposit is untouched: it is what sends the job to the maker.
 */
import { type OwnFabricPrice, ownFabricOnJob } from "./own-fabric"
import { type BillAdjustmentLike, type BillLike, type BillPaymentLike, billHasAnyPayment, billRemainingOwed } from "./purchase-bill"

import { isSamplePriced, jobPattern } from "./sample-price"

export type BillJobLike = {
  status: "awaiting_payment" | "sent" | "cancelled" | string
  quality_checked_at?: string | Date | null
}

/**
 * `fault_asked` — a sample failed and the maker is asked whether it is their
 * mistake. `fault_with_jyt` — they disagreed or did not answer: JYT decides.
 * `with_jyt_inspection` — the producer paid for JYT's inspection and its report
 * is not in: they check the work after reading it.
 */
export const ESTIMATE_JOB_STATES = [
  "awaiting_payment",
  "with_maker",
  "with_jyt_inspection",
  "awaiting_check",
  "fault_asked",
  "fault_with_jyt",
  "rework",
  "checked",
  "cancelled",
] as const
export type EstimateJobState = (typeof ESTIMATE_JOB_STATES)[number]

const realTaskId = (id: string | null | undefined) => (id && id !== "claiming" ? id : null)

/**
 * Where a maker's job stands. The stored `status` stops at `sent` (the guards
 * key on it); a passed check is `quality_checked_at`. Read this, never the raw
 * status, when showing a job (#2732: a checked, paid job read as "sent").
 */
export function estimateJobState(
  job: BillJobLike & {
    rework_task_id?: string | null
    quality_check_task_id?: string | null
    fault_check_id?: string | null
    fault_with_jyt_at?: string | Date | null
    inspection_waiting_since?: string | Date | null
  }
): EstimateJobState {
  if (job.status === "cancelled") return "cancelled"
  if (job.status === "awaiting_payment") return "awaiting_payment"
  if (job.quality_checked_at) return "checked"
  if (job.rework_task_id) return "rework"
  if (job.fault_check_id) return job.fault_with_jyt_at ? "fault_with_jyt" : "fault_asked"
  if (realTaskId(job.quality_check_task_id)) return "awaiting_check"
  if (job.inspection_waiting_since) return "with_jyt_inspection"
  return "with_maker"
}

/** A job the maker has (or had) in hand whose work the producer has not yet checked. */
const awaitingCheck = (job: BillJobLike | null | undefined) =>
  !!job && job.status === "sent" && !job.quality_checked_at

/**
 * True when a bill's balance must wait: some job on it went to a maker and its
 * work is not checked yet. A cancelled job (withdrawn, or the maker declined)
 * holds nothing — its money is credited back instead.
 *
 * On a clubbed bill (pass `bill`) a paid job that has not gone out yet, because
 * its fabric is still on the way, holds the balance too: nothing is made yet.
 */
export function balanceHeldForQualityCheck(
  jobs: BillJobLike[] | null | undefined,
  bill?: { first_payment_amount?: number | string | null } | null
): boolean {
  const clubbed = bill?.first_payment_amount !== null && bill?.first_payment_amount !== undefined
  return (jobs ?? []).some((j) => awaitingCheck(j) || (clubbed && j?.status === "awaiting_payment"))
}

export type MakerPayoutHold = "awaiting_quality_check" | "bill_not_paid" | "job_cancelled" | null

/** All that is still owed is courier cost, which the maker's pay never waits for. */
const onlyCourierOwed = (bill: any): boolean => {
  const courier = Number(bill?.courier_rupees ?? 0)
  if (!(courier > 0) || bill.status === "cancelled" || !bill.payments) return false
  return billHasAnyPayment(bill.payments) && billRemainingOwed(bill, bill.payments, bill.adjustments ?? []) <= courier
}

/**
 * Why the maker's payout for this job may not be approved yet, or null.
 *
 * The check comes first: a bill paid in full up front (`payment_mode: full`)
 * still waits for the producer to look at the work — the supplier rule from
 * S1c ("paid only after the goods pass the check") applied to makers.
 */
export function makerPayoutHold(
  job: (BillJobLike & { pattern_kept_at?: string | Date | null }) | null | undefined,
  bill:
    | (Partial<BillLike> & { courier_rupees?: number | null; payments?: BillPaymentLike[] | null; adjustments?: BillAdjustmentLike[] | null })
    | null
    | undefined
): MakerPayoutHold {
  if (!job) return null
  // The sample ended, but its pattern was made: that, and only that, is still paid.
  if (job.status === "cancelled" && job.pattern_kept_at) return bill?.status === "paid" ? null : "bill_not_paid"
  // Withdrawn, declined, or failed its last check: the maker is owed nothing.
  if (job.status === "cancelled") return "job_cancelled"
  if (!job.quality_checked_at) return "awaiting_quality_check"
  if (bill?.status !== "paid" && !onlyCourierOwed(bill)) return "bill_not_paid"
  return null
}

export const MAKER_PAYOUT_HOLD_MESSAGE: Record<Exclude<MakerPayoutHold, null>, string> = {
  awaiting_quality_check:
    "the producer has not finished checking the maker's work yet (their 'Maker job quality check' task)",
  bill_not_paid: "the producer has not paid the balance for this job yet",
  job_cancelled: "the job was cancelled (withdrawn, declined, or it failed its last quality check) — the maker is not paid for it",
}

/**
 * #2753 QC — the supplier rule for makers (founder, 2026-12-05): two reworks
 * after the first failed check; the third failure returns the money.
 */
export const MAX_REWORK_TRIES = 2

export type JobCheckLike = {
  result: "passed" | "failed" | string
  outcome?: "rework" | "money_back" | "partial_credit" | "asked_maker" | string | null
  credit_amount?: number | string | null
  credit_jyt_amount?: unknown
}

/** What a producer's failed check does next, given the checks already recorded. */
export function nextFailureOutcome(priorChecks: JobCheckLike[] | null | undefined): "rework" | "money_back" {
  const reworks = (priorChecks ?? []).filter((c) => c?.result === "failed" && c.outcome === "rework").length
  return reworks >= MAX_REWORK_TRIES ? "money_back" : "rework"
}

/** How many reworks the maker has been asked for so far. */
export const reworkCount = (checks: JobCheckLike[] | null | undefined) =>
  (checks ?? []).filter((c) => c?.result === "failed" && c.outcome === "rework").length

/** Partial credits JYT gave on this job — they come off the maker's payout too. */
export const jobPartialCredits = (checks: JobCheckLike[] | null | undefined) =>
  Math.round(
    (checks ?? [])
      .filter((c) => c?.result === "failed" && c.outcome === "partial_credit")
      .reduce((s, c) => s + Math.abs(Number(c.credit_amount) || 0), 0) * 100
  ) / 100

const round2 = (n: number) => Math.round(n * 100) / 100

/** Of those credits, what came out of JYT's own fee: the maker does not lose it. */
const jobJytCredits = (checks: JobCheckLike[] | null | undefined) =>
  round2(
    (checks ?? [])
      .filter((c) => c?.result === "failed" && c.outcome === "partial_credit")
      .reduce((s, c) => s + Math.abs(Number(c.credit_jyt_amount) || 0), 0)
  )

/**
 * What the producer is paying for the job's work: the agreed amount less JYT's
 * partial credits, never below 0. This is what a partial credit is capped at and
 * what comes back to the producer when the job fails its last check — the
 * producer never pays JYT's share separately, so it never gets it back separately.
 */
export const jobNetAmount = (amount: number | string, checks: JobCheckLike[] | null | undefined) =>
  Math.max(0, round2(Number(amount) - jobPartialCredits(checks)))

/**
 * #2791 — JYT keeps a share of every maker job, taken FROM the maker's pay
 * (founder, 2026-12-06: ₹10,000 quoted → the maker gets ₹8,500). The rate is
 * frozen on the job when the producer accepts (`commission_bps`); a job with no
 * rate (accepted before #2791) pays the maker in full.
 */
export const jobCommission = (net: number, commissionBps: number | null | undefined) => {
  const bps = Number(commissionBps)
  if (!Number.isFinite(bps) || bps <= 0) return 0
  return round2((net * Math.min(10000, bps)) / 10000)
}

/** What the maker is owed: what the producer pays for the work, less JYT's share. */
export const makerOwedForJob = (
  amount: number | string,
  checks: JobCheckLike[] | null | undefined,
  commissionBps?: number | null,
  /** Their own fabric inside `amount`: JYT's share is on their work, never on it. */
  own?: Pick<OwnFabricPrice, "amount" | "maker"> | null
) => {
  const net = jobNetAmount(amount, checks)
  const fabric = Math.min(net, own?.amount ?? 0)
  const notTheirs = own ? Math.min(fabric, round2(own.amount - own.maker)) : 0
  return Math.max(0, round2(net - jobCommission(round2(net - fabric), commissionBps) - notTheirs))
}

type JobForPay = {
  amount: number | string
  commission_bps?: number | null
  status?: string
  maker_amount?: unknown
  pattern_amount?: unknown
  pattern_kept_at?: string | Date | null
  own_fabric?: unknown
}

/**
 * What the maker of this job is owed, whichever way it was priced: `fixed` is
 * paid once (a sample's pattern), `pieces` for the pieces, which a caller may
 * scale by how many were made or handed over.
 */
export function makerOwedOnJob(job: JobForPay, checks: JobCheckLike[] | null | undefined): { total: number; fixed: number; pieces: number } {
  if (!isSamplePriced(job)) {
    const total = makerOwedForJob(job.amount, checks, job.commission_bps, ownFabricOnJob(job))
    return { total, fixed: 0, pieces: total }
  }
  const fixed = jobPattern(job)
  if (job.status === "cancelled") return { total: job.pattern_kept_at ? fixed : 0, fixed: job.pattern_kept_at ? fixed : 0, pieces: 0 }
  const pieces = Math.max(0, round2(Number(job.maker_amount) - fixed - jobPartialCredits(checks) + jobJytCredits(checks)))
  return { total: round2(fixed + pieces), fixed, pieces }
}

/** What a maker receives for a quote of `price` at `commissionBps` — for the "you receive" line. */
export const makerTakeHome = (price: number, commissionBps: number | null | undefined) =>
  Math.max(0, round2(price - jobCommission(price, commissionBps)))
