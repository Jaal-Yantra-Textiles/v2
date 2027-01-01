import { decideInGstSlab, isShawlHsCode } from "../../modules/in-gst-tax/lib/slab"

export type MadeToOrderLine = {
  title: string | null
  size: string | null
  quantity: number
  agreed_unit_amount: unknown
  charged_once: boolean
  hs_code: string | null
  handmade_shawl: boolean
  quoted_unit_weight_grams: number | null
  note: string | null
}

/** What staff must still fill in, in words. */
export const madeToOrderProblems = (lines: MadeToOrderLine[]): string[] =>
  lines.flatMap((l, i) => {
    const name = l.title?.trim() || `Line ${i + 1}`
    return [
      ...(l.title?.trim() ? [] : [`${name}: give it a name.`]),
      ...(Number(l.agreed_unit_amount) > 0 ? [] : [`${name}: fill in the price.`]),
      ...(Number(l.quantity) > 0 ? [] : [`${name}: fill in the number of pieces.`]),
      ...(l.charged_once || Number(l.quoted_unit_weight_grams) > 0 ? [] : [`${name}: fill in the weight of one piece.`]),
      ...(l.handmade_shawl && !isShawlHsCode(l.hs_code) ? [`${name}: a handmade shawl needs HSN 6214 or 6117.`] : []),
    ]
  })

/**
 * Where the Indian GST rule gives another rate than staff agreed. A warning on
 * the draft page; the mint decides, from the tax it really gets.
 */
export const gstProblems = (lines: MadeToOrderLine[], rate: number | null): string[] =>
  rate == null
    ? []
    : lines.flatMap((l) => {
        if (!(Number(l.agreed_unit_amount) > 0)) return []
        const real = decideInGstSlab({
          unit_price: Number(l.agreed_unit_amount),
          quantity: Number(l.quantity) || 1,
          is_tax_inclusive: false,
          hs_code: l.hs_code,
          handmade_shawl: l.handmade_shawl,
        }).rate
        return real === rate ? [] : [`${l.title}: GST is ${real}% for this price and HSN, and ${rate}% was agreed.`]
      })
