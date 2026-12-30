import { resolveDepositPct, splitDeposit } from "../../payment_schedule/lib/split"

/**
 * PURE. What a buyer pays for a quote, now and later. The quote page shows
 * these figures and acceptance charges them, so both must come from here.
 *
 * `already_paid` is the refundable deposit from the buyer's request (#2984). It
 * comes off the order first, and the percentage is taken of what is left.
 */
export type QuoteAmountDue = {
  /** The whole order, tax included. */
  total: number
  already_paid: number
  /** `total` less what is already paid: `deposit_amount + balance_amount`. */
  left_to_pay: number
  deposit_pct: number
  deposit_amount: number
  balance_amount: number
}

export function quoteAmountDue(input: {
  total: number
  already_paid?: number | null
  /** Null: the quote names none, which means 30%. 0 means nothing now. */
  deposit_pct: number | null | undefined
}): QuoteAmountDue {
  const total = Number(input.total)
  const paid = Number(input.already_paid) || 0
  const left = paid > 0 ? Math.round((total - paid) * 100) / 100 : total
  return {
    total,
    already_paid: paid,
    left_to_pay: left,
    ...splitDeposit(left, resolveDepositPct(input.deposit_pct)),
  }
}
