import { decideInGstSlab, shippingRate } from "./slab"

/**
 * What an existing INR order's GST would be under the per-piece rule (#2973),
 * line by line. Pure, so the maintenance job's preview is testable.
 *
 * 🔑 A tax-INCLUSIVE line (store prices) keeps its total when the rate moves:
 * only the GST inside it changes. A tax-EXCLUSIVE line (design orders) adds the
 * GST on top, so the order total, and what the buyer owes, moves with it.
 */

export type RecheckLine = {
  id: string
  kind: "item" | "shipping"
  title: string
  unit_price: number
  quantity: number
  discount: number
  is_tax_inclusive: boolean
  hs_code: string | null
  /** Staff-confirmed handmade shawl (`confirmedHandmadeShawls`). */
  handmade_shawl?: boolean
  current_rate: number
}

export type RecheckedLine = RecheckLine & {
  new_rate: number
  tax_before: number
  tax_after: number
  total_before: number
  total_after: number
}

export type RecheckResult = {
  lines: RecheckedLine[]
  changed: RecheckedLine[]
  tax_before: number
  tax_after: number
  total_before: number
  total_after: number
}

const r2 = (n: number) => Math.round(n * 100) / 100

function lineTax(base: number, rate: number, inclusive: boolean) {
  if (inclusive) {
    const tax = base - base / (1 + rate / 100)
    return { tax, total: base }
  }
  const tax = (base * rate) / 100
  return { tax, total: base + tax }
}

export function recheckOrderGst(lines: RecheckLine[]): RecheckResult {
  const items = lines.filter((l) => l.kind === "item")
  const goodsRates = items.map(
    (l) =>
      decideInGstSlab({
        unit_price: l.unit_price,
        quantity: l.quantity,
        line_discount: l.discount,
        is_tax_inclusive: l.is_tax_inclusive,
        hs_code: l.hs_code,
        handmade_shawl: l.handmade_shawl,
      }).rate
  )
  const shipRate = shippingRate(goodsRates)

  let i = 0
  const out: RecheckedLine[] = lines.map((l) => {
    const new_rate = l.kind === "item" ? goodsRates[i++] : shipRate
    const base = Math.max(0, l.unit_price * l.quantity - l.discount)
    const before = lineTax(base, l.current_rate, l.is_tax_inclusive)
    const after = lineTax(base, new_rate, l.is_tax_inclusive)
    return {
      ...l,
      new_rate,
      tax_before: r2(before.tax),
      tax_after: r2(after.tax),
      total_before: r2(before.total),
      total_after: r2(after.total),
    }
  })

  const sum = (k: keyof RecheckedLine) => r2(out.reduce((s, l) => s + Number(l[k]), 0))
  return {
    lines: out,
    changed: out.filter((l) => l.new_rate !== l.current_rate),
    tax_before: sum("tax_before"),
    tax_after: sum("tax_after"),
    total_before: sum("total_before"),
    total_after: sum("total_after"),
  }
}
