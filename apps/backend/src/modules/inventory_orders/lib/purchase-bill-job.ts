/**
 * #2753 QC — when a maker's job lets money move. PURE.
 *
 * Founder, 2026-12-05: the producer's BALANCE becomes payable only after the
 * producer has checked the maker's finished work (a "Maker job quality check"
 * task), and the maker is paid only once the producer's bill is paid in full.
 * The deposit is untouched: it is what sends the job to the maker.
 */

export type BillJobLike = {
  status: "awaiting_payment" | "sent" | "cancelled" | string
  quality_checked_at?: string | Date | null
}

/** A job the maker has (or had) in hand whose work the producer has not yet checked. */
const awaitingCheck = (job: BillJobLike | null | undefined) =>
  !!job && job.status === "sent" && !job.quality_checked_at

/**
 * True when a bill's balance must wait: some job on it went to a maker and its
 * work is not checked yet. A cancelled job (withdrawn, or the maker declined)
 * holds nothing — its money is credited back instead.
 */
export function balanceHeldForQualityCheck(jobs: BillJobLike[] | null | undefined): boolean {
  return (jobs ?? []).some(awaitingCheck)
}

export type MakerPayoutHold = "awaiting_quality_check" | "bill_not_paid" | null

/**
 * Why the maker's payout for this job may not be approved yet, or null.
 *
 * The check comes first: a bill paid in full up front (`payment_mode: full`)
 * still waits for the producer to look at the work — the supplier rule from
 * S1c ("paid only after the goods pass the check") applied to makers.
 */
export function makerPayoutHold(
  job: BillJobLike | null | undefined,
  bill: { status?: string | null } | null | undefined
): MakerPayoutHold {
  if (!job || job.status === "cancelled") return null
  if (!job.quality_checked_at) return "awaiting_quality_check"
  if (bill?.status !== "paid") return "bill_not_paid"
  return null
}

export const MAKER_PAYOUT_HOLD_MESSAGE: Record<Exclude<MakerPayoutHold, null>, string> = {
  awaiting_quality_check:
    "the producer has not finished checking the maker's work yet (their 'Maker job quality check' task)",
  bill_not_paid: "the producer has not paid the balance for this job yet",
}
