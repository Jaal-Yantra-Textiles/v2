/** #2608: what the makers charge us for one style, against what the buyer sees. Staff only. Pure. */
import { buildBriefOrder, readPart, type BriefPartLike } from "./brief-parts"

export type BriefMargin = {
  currency_code: string
  /** Before GST, for the whole order. */
  cost_low: number
  cost_high: number
  margin_low: number
  margin_high: number
  /** The margin as a share of the price, in percent. */
  percent_low: number | null
  percent_high: number | null
  /** Steps with no price or no cost yet. While there are any, the margin is not the real one. */
  missing: string[]
}

const round = (n: number, by = 100) => Math.round(n * by) / by

/** Null while no step has a cost, or the number of pieces is not known. `steps` are the counted ones. */
export const optionMargin = (
  steps: any[],
  parts: BriefPartLike[],
  opts: { currency: string; quantity: number | null }
): BriefMargin | null => {
  if (!steps.some((s) => s.choices.some((c: any) => c.cost))) return null
  const pieces = parts.length ? parts : opts.quantity ? [readPart({ id: "all", option_id: "all", title: "", quantity: opts.quantity })] : []
  if (!pieces.length) return null
  const sum = (pick: "estimate" | "cost") =>
    buildBriefOrder(
      steps.map((s) => ({ ...s, choices: s.choices.map((c: any) => ({ id: c.id, estimate: c[pick] })) })),
      pieces,
      { currency: opts.currency }
    )
  const price = sum("estimate")
  const cost = sum("cost")
  const margin_low = round(price.subtotal_low - cost.subtotal_high)
  const margin_high = round(price.subtotal_high - cost.subtotal_low)
  const share = (margin: number, of: number) => (of > 0 ? round((margin / of) * 100, 10) : null)
  return {
    currency_code: opts.currency,
    cost_low: cost.subtotal_low,
    cost_high: cost.subtotal_high,
    margin_low,
    margin_high,
    percent_low: share(margin_low, price.subtotal_low),
    percent_high: share(margin_high, price.subtotal_high),
    missing: [...new Set([...price.pending, ...cost.pending])],
  }
}
