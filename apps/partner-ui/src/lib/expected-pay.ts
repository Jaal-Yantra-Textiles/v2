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
  low: string | null
  high: string | null
  basis: string | null
}

export const payView = (row: PayRow | null | undefined): PayView | null => {
  const pay = row?.expected_pay
  if (pay && Number(pay.amount) > 0) {
    const max = Number(pay.amount_max)
    return {
      kind: pay.kind === "agreed" ? "agreed" : "estimate",
      low: money(pay.amount, pay.currency_code),
      high: max > Number(pay.amount) ? money(max, pay.currency_code) : null,
      basis: pay.basis_text?.trim() || null,
    }
  }
  return row?.price_unset ? { kind: "unset", low: null, high: null, basis: null } : null
}
