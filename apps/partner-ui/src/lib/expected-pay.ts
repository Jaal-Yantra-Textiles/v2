import { money } from "./payment-submission-money"

/**
 * What a job pays its maker, for reading only (`expected_pay` on a run or a
 * design order). It never fills a price field: an estimate is nobody's promise.
 *
 * The sentence saying where the figure comes from is the server's
 * (`basis_text`); the headings are `partner.expectedPay` in en.json. Change the
 * wording there, nowhere else.
 */
export type ExpectedPay = {
  kind: "agreed" | "estimate"
  amount: number
  /** Set when the evidence is a range; `amount` is then its low end. */
  amount_max?: number | null
  /** `amount` is the most it can come to (the top of the maker's own rate). */
  amount_is_max?: boolean | null
  currency_code: string
  basis_text?: string | null
}

type PayRow = {
  expected_pay?: ExpectedPay | null
  /** Open and paid by the piece or the job, with no figure to go on yet. */
  price_unset?: boolean | null
}

export type PayView = {
  kind: "agreed" | "estimate" | "unset"
  amount: string | null
  /** The other end of a range. */
  high: string | null
  upTo: boolean
  basis: string | null
}

export const payView = (row: PayRow | null | undefined): PayView | null => {
  const pay = row?.expected_pay
  if (pay && Number(pay.amount) > 0) {
    const max = Number(pay.amount_max)
    const upTo = !!pay.amount_is_max
    return {
      kind: pay.kind === "agreed" ? "agreed" : "estimate",
      amount: money(pay.amount, pay.currency_code),
      upTo,
      high: !upTo && max > Number(pay.amount) ? money(max, pay.currency_code) : null,
      basis: pay.basis_text?.trim() || null,
    }
  }
  return row?.price_unset ? { kind: "unset", amount: null, high: null, upTo: false, basis: null } : null
}
