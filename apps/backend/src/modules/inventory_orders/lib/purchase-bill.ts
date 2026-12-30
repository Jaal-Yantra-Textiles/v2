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
  /** Clubbed price: what must be in first, frozen (see the model). Null = `deposit_pct` rules. */
  first_payment_amount?: number | string | null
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
  purchase_bill_material_id?: string | null
  inventory_order_id?: string | null
  reason?: string | null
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
 * The founder's clubbed price (2026-12-29): what must be in before anything on
 * a fabric + making bill goes out, or null on an ordinary bill. Fabric that
 * has since come off the bill (lapsed, taken back) comes off this too, so the
 * first payment never asks for fabric the producer no longer gets.
 */
export function billFirstPayment(bill: BillLike, adjustments?: BillAdjustmentLike[] | null): number | null {
  if (bill.first_payment_amount === null || bill.first_payment_amount === undefined) return null
  const fabricCredits = (adjustments ?? [])
    .filter(
      (a) => a?.kind === "credit" && a.status !== "cancelled" && !!(a.purchase_bill_material_id || a.inventory_order_id)
    )
    .reduce((s, a) => s + n(a.amount), 0)
  return Math.max(0, Math.round(n(bill.first_payment_amount) - fabricCredits))
}

/**
 * May what is on this bill go out: purchases to suppliers, JYT fabric to the
 * producer, the job to the maker? An ordinary bill: on its first money. A
 * clubbed bill: only once the whole first payment is in, because JYT never
 * fronts fabric money (part of it can land from the fabric's old link).
 */
export function billReleased(
  bill: BillLike,
  payments: BillPaymentLike[] | null | undefined,
  adjustments?: Array<BillAdjustmentLike & { reason?: string | null }> | null
): boolean {
  if (billPaidByCredit(bill, payments, adjustments)) return true
  const settled = billSettledSoFar(payments)
  if (!(settled > 0)) return false
  const first = billFirstPayment(bill, adjustments)
  if (first === null) return true
  if (bill.status === "cancelled") return false
  return settled >= first || billRemainingOwed(bill, payments, adjustments) === 0
}

/**
 * What to ask for next, or null when nothing is owed.
 *
 * - full mode: the whole remainder (`full` the first time, `balance` after a
 *   part-payment — which full mode never creates, but money is money).
 * - deposit mode: `deposit_pct` of the total until a deposit is paid, then the
 *   remainder as `balance`.
 * - a clubbed bill (`first_payment_amount`): what is still missing of that
 *   frozen amount, then the remainder as `balance`.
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

  const first = billFirstPayment(bill, adjustments)
  if (first !== null) {
    const missing = Math.round(first - paid)
    return missing > 0
      ? { kind: bill.payment_mode === "deposit" ? "deposit" : "full", amount: Math.min(remaining, missing) }
      : { kind: "balance", amount: remaining }
  }

  if (bill.payment_mode === "deposit") {
    const depositPaid = (payments ?? []).some((p) => p.kind === "deposit" && stepDone(p))
    if (!depositPaid) {
      const pct = n(bill.deposit_pct) || DEFAULT_DEPOSIT_PCT
      // A purchase cancelled before payment was never bought: the deposit is a share of the rest.
      const cancelled = (adjustments ?? []).filter((a) => a?.reason === "purchase_cancelled")
      const deposit = Math.min(remaining, Math.max(1, Math.round(((total - billCreditsTotal(cancelled)) * pct) / 100)))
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
  const first = billFirstPayment(bill, adjustments)
  if (first !== null) return paid > 0 && paid >= first ? "deposit_paid" : "awaiting_payment"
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
