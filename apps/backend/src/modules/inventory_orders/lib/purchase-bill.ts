/**
 * #2732 S1b — the arithmetic of a producer's purchase bill. PURE, so the route,
 * the workflow and the webhook cannot disagree about what is owed.
 *
 * 🔴 Whole rupees. PayU's payment link rounds `subAmount` to an integer, so an
 * amount with paise would be asked for as one number and recorded as another.
 * The bill total is rounded ONCE, at creation (`billTotalFromCeilings`), and
 * every amount below is derived from that whole number.
 */

export const DEFAULT_DEPOSIT_PCT = 50

export type BillMode = "full" | "deposit"
export type BillPaymentKind = "full" | "deposit" | "balance"
export type BillStatus = "awaiting_payment" | "deposit_paid" | "paid" | "cancelled"

export type BillLike = {
  total: number | string
  payment_mode: BillMode
  deposit_pct?: number | null
  status?: BillStatus | string
}

export type BillPaymentLike = {
  kind: BillPaymentKind | string
  amount: number | string
  status: "pending" | "paid" | "waived" | "cancelled" | string
}

const n = (v: unknown) => {
  const x = Number(v)
  return Number.isFinite(x) ? x : 0
}

/** The bill total: the orders' payable ceilings (goods + charges), in whole rupees. */
export function billTotalFromCeilings(ceilings: number[]): number {
  return Math.round(ceilings.reduce((s, c) => s + n(c), 0))
}

/** MONEY received. A waived step is not money: see `billSettledSoFar`. */
export function billPaidSoFar(payments: BillPaymentLike[] | null | undefined): number {
  return (payments ?? []).filter((p) => p?.status === "paid").reduce((s, p) => s + n(p.amount), 0)
}

/**
 * Steps JYT waived (founder 2026-12-23): the bill and its lines stay, the
 * step is recorded as `waived` with who and why, and no money came in. It
 * moves the bill along like a payment, and is never money we hold: it can
 * never be refunded.
 */
export function billWaivedSoFar(payments: BillPaymentLike[] | null | undefined): number {
  return (payments ?? []).filter((p) => p?.status === "waived").reduce((s, p) => s + n(p.amount), 0)
}

/** What no longer has to be asked for: money received plus what was waived. */
export function billSettledSoFar(payments: BillPaymentLike[] | null | undefined): number {
  return billPaidSoFar(payments) + billWaivedSoFar(payments)
}

/** A step is done when it was paid or waived. */
const stepDone = (p: BillPaymentLike) => p?.status === "paid" || p?.status === "waived"

export type BillAdjustmentLike = {
  kind: "credit" | "refund" | string
  amount: number | string
  status: "active" | "cancelled" | string
}

const live = (adjustments: BillAdjustmentLike[] | null | undefined, kind: "credit" | "refund") =>
  (adjustments ?? []).filter((a) => a?.kind === kind && a.status !== "cancelled").reduce((s, a) => s + n(a.amount), 0)

const r2 = (v: number) => Math.round(v * 100) / 100

/** #2732 S1c-b — what the quality check took off the bill (partial credits, failed purchases, cheaper replacements). */
export const billCreditsTotal = (adjustments: BillAdjustmentLike[] | null | undefined) => r2(live(adjustments, "credit"))

/** #2732 S1c-b — money already sent back to the producer. */
export const billRefundedTotal = (adjustments: BillAdjustmentLike[] | null | undefined) => r2(live(adjustments, "refund"))

/** What the producer owes in all: the frozen total less credits, never below 0. */
export function billEffectiveTotal(bill: BillLike, adjustments?: BillAdjustmentLike[] | null): number {
  return r2(Math.max(0, Math.round(n(bill.total)) - billCreditsTotal(adjustments)))
}

/** Paid less refunded — the producer's money we still hold. */
const netPaid = (payments: BillPaymentLike[] | null | undefined, adjustments?: BillAdjustmentLike[] | null) =>
  r2(billPaidSoFar(payments) - billRefundedTotal(adjustments))

/**
 * #2732 S1c-b — money we owe BACK to the producer: what we hold beyond what
 * they now owe. 0 until credits push the bill below what was paid.
 */
export function billRefundDue(
  bill: BillLike,
  payments: BillPaymentLike[] | null | undefined,
  adjustments?: BillAdjustmentLike[] | null
): number {
  // What had to come in as money: the total less credits, less what was waived.
  // A cancelled bill owes nothing: every rupee paid on it is due back (money
  // that landed on a withdrawn bill could not be recorded as refunded).
  const owedInMoney =
    bill.status === "cancelled" ? 0 : Math.max(0, billEffectiveTotal(bill, adjustments) - billWaivedSoFar(payments))
  return r2(Math.max(0, netPaid(payments, adjustments) - owedInMoney))
}

/** Everything still owed on the bill, in whole rupees: the total less credits, money in and waivers. */
export function billRemainingOwed(
  bill: BillLike,
  payments: BillPaymentLike[] | null | undefined,
  adjustments?: BillAdjustmentLike[] | null
): number {
  if (bill.status === "cancelled") return 0
  return Math.max(
    0,
    Math.round(billEffectiveTotal(bill, adjustments) - netPaid(payments, adjustments) - billWaivedSoFar(payments))
  )
}

/**
 * What to ask for next, or null when nothing is owed.
 *
 * - full mode: the whole remainder (`full` the first time, `balance` after a
 *   part-payment — which full mode never creates, but money is money).
 * - deposit mode: `deposit_pct` of the total until a deposit is paid, then the
 *   remainder as `balance`.
 *
 * #2732 S1c-b: the remainder is against the total LESS credits, so a partial
 * credit lowers the balance still to pay, and a fully-credited bill asks for
 * nothing. Amounts asked are whole rupees (PayU).
 */
export function nextBillStep(
  bill: BillLike,
  payments: BillPaymentLike[] | null | undefined,
  adjustments?: BillAdjustmentLike[] | null
): { kind: BillPaymentKind; amount: number } | null {
  if (bill.status === "cancelled") return null
  const total = Math.round(n(bill.total))
  const paid = billSettledSoFar(payments)
  const remaining = Math.round(
    billEffectiveTotal(bill, adjustments) - netPaid(payments, adjustments) - billWaivedSoFar(payments)
  )
  if (remaining <= 0) return null

  if (bill.payment_mode === "deposit") {
    const depositPaid = (payments ?? []).some((p) => p.kind === "deposit" && stepDone(p))
    if (!depositPaid) {
      const pct = n(bill.deposit_pct) || DEFAULT_DEPOSIT_PCT
      const deposit = Math.min(remaining, Math.max(1, Math.round((total * pct) / 100)))
      return { kind: "deposit", amount: deposit }
    }
    return { kind: "balance", amount: remaining }
  }
  return { kind: paid > 0 ? "balance" : "full", amount: remaining }
}

/** The bill's status, derived from its payments (and credits). Never set by hand. */
export function nextBillStatus(
  bill: BillLike,
  payments: BillPaymentLike[] | null | undefined,
  adjustments?: BillAdjustmentLike[] | null
): BillStatus {
  if (bill.status === "cancelled") return "cancelled"
  // Founder 2026-12-28 — a transit-loss credit that covers everything owed
  // settles the bill: it never reads as waiting for money.
  if (billPaidByCredit({ ...bill, status: undefined }, payments, adjustments as any)) return "paid"
  const paid = billSettledSoFar(payments)
  if (paid > 0 && nextBillStep({ ...bill, status: undefined }, payments, adjustments) === null) return "paid"
  if ((payments ?? []).some((p) => p.kind === "deposit" && stepDone(p))) return "deposit_paid"
  return "awaiting_payment"
}

/**
 * Founder 2026-12-28 — nothing is owed and a transit-loss credit is what
 * covered it: the bill is settled without a payment (jobs may go out).
 */
export function billPaidByCredit(
  bill: BillLike,
  payments: BillPaymentLike[] | null | undefined,
  adjustments: Array<BillAdjustmentLike & { reason?: string | null }> | null | undefined
): boolean {
  if (bill.status === "cancelled") return false
  const transitCredit = (adjustments ?? []).some(
    (a) => a?.kind === "credit" && a.status !== "cancelled" && a.reason === "transit_loss_credit" && n(a.amount) > 0
  )
  return transitCredit && billRemainingOwed(bill, payments, adjustments) === 0
}

/** True once a step was paid or waived — the point at which orders go to suppliers and jobs to makers. */
export function billHasAnyPayment(payments: BillPaymentLike[] | null | undefined): boolean {
  return billSettledSoFar(payments) > 0
}
