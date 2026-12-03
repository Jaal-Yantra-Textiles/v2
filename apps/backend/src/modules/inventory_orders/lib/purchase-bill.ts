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
  status: "pending" | "paid" | "cancelled" | string
}

const n = (v: unknown) => {
  const x = Number(v)
  return Number.isFinite(x) ? x : 0
}

/** The bill total: the orders' payable ceilings (goods + charges), in whole rupees. */
export function billTotalFromCeilings(ceilings: number[]): number {
  return Math.round(ceilings.reduce((s, c) => s + n(c), 0))
}

export function billPaidSoFar(payments: BillPaymentLike[] | null | undefined): number {
  return (payments ?? []).filter((p) => p?.status === "paid").reduce((s, p) => s + n(p.amount), 0)
}

/**
 * What to ask for next, or null when nothing is owed.
 *
 * - full mode: the whole remainder (`full` the first time, `balance` after a
 *   part-payment — which full mode never creates, but money is money).
 * - deposit mode: `deposit_pct` of the total until a deposit is paid, then the
 *   remainder as `balance`.
 */
export function nextBillStep(
  bill: BillLike,
  payments: BillPaymentLike[] | null | undefined
): { kind: BillPaymentKind; amount: number } | null {
  if (bill.status === "cancelled") return null
  const total = Math.round(n(bill.total))
  const paid = billPaidSoFar(payments)
  const remaining = total - paid
  if (remaining <= 0) return null

  if (bill.payment_mode === "deposit") {
    const depositPaid = (payments ?? []).some((p) => p.kind === "deposit" && p.status === "paid")
    if (!depositPaid) {
      const pct = n(bill.deposit_pct) || DEFAULT_DEPOSIT_PCT
      const deposit = Math.min(remaining, Math.max(1, Math.round((total * pct) / 100)))
      return { kind: "deposit", amount: deposit }
    }
    return { kind: "balance", amount: remaining }
  }
  return { kind: paid > 0 ? "balance" : "full", amount: remaining }
}

/** The bill's status, derived from its payments. Never set by hand. */
export function nextBillStatus(bill: BillLike, payments: BillPaymentLike[] | null | undefined): BillStatus {
  if (bill.status === "cancelled") return "cancelled"
  const total = Math.round(n(bill.total))
  const paid = billPaidSoFar(payments)
  if (total > 0 && paid >= total) return "paid"
  if ((payments ?? []).some((p) => p.kind === "deposit" && p.status === "paid")) return "deposit_paid"
  return "awaiting_payment"
}

/** True once any money has been received — the point at which orders go to suppliers. */
export function billHasAnyPayment(payments: BillPaymentLike[] | null | undefined): boolean {
  return billPaidSoFar(payments) > 0
}
