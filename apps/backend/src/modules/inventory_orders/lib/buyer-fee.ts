/**
 * JYT's margin on a producer's purchase from a supplier partner.
 *
 * The order's lines and `total_price` stay the SUPPLIER's price: that is what
 * the supplier sees and is paid. The buyer pays that plus JYT's fee, a share of
 * the goods frozen on the order at purchase (`jyt_fee_bps`). The fee is not
 * charged on courier or tax lines, and no GST is added to it.
 *
 * ONE place for the buyer's figure, used only on buyer-side reads and bills.
 * What the supplier is owed stays `orderPayableCeiling`.
 *
 * An order with no `jyt_fee_bps` (every order before this, JYT's own orders,
 * a maker's own fabric) has no fee: the buyer's figure is exactly the ceiling.
 *
 * Rounding: once per order, on the goods total, half up to the paisa. Never
 * per line, so the lines can be shown with a buyer price without their sum
 * deciding anything.
 *
 * PURE.
 */
import { OrderCharge, orderPayableCeiling } from "./order-charges"

/** 10% on top of the supplier's price. */
export const PURCHASE_FEE_BPS = 1000
const MAX_FEE_BPS = 5000

const num = (v: unknown) => {
  const x = Number(v ?? 0)
  return Number.isFinite(x) ? x : 0
}
const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100

/** The share charged on a NEW purchase. A wrong or missing setting falls back to 10%, never to a guess above the cap. */
export function purchaseFeeBps(env: Record<string, string | undefined> = process.env): number {
  const raw = env.JYT_PURCHASE_FEE_BPS
  if (raw == null || String(raw).trim() === "") return PURCHASE_FEE_BPS
  const n = Number(raw)
  return Number.isInteger(n) && n >= 0 && n <= MAX_FEE_BPS ? n : PURCHASE_FEE_BPS
}

type FeeOrder = { total_price?: number | string | null; jyt_fee_bps?: number | string | null } | null | undefined

/** The share frozen on this order, or 0 when it carries none (or something that is not a sane share). */
export function orderFeeBps(order: FeeOrder): number {
  if (order?.jyt_fee_bps == null) return 0
  const n = Number(order.jyt_fee_bps)
  return Number.isInteger(n) && n > 0 && n <= MAX_FEE_BPS ? n : 0
}

/** JYT's fee on this order's goods as they stand now. */
export function buyerFee(order: FeeOrder): number {
  const bps = orderFeeBps(order)
  return bps ? round2((Math.max(0, num(order?.total_price)) * bps) / 10000) : 0
}

/** What the BUYER pays for this order: what the supplier is owed, plus JYT's fee. */
export function buyerPayable(order: FeeOrder, charges: OrderCharge[] | null | undefined): number {
  return round2(orderPayableCeiling(order, charges) + buyerFee(order))
}

/**
 * A part of the goods, given in the supplier's price (a partial credit from a
 * quality check), as the buyer paid for it: the fee comes back in proportion.
 */
export function buyerShareOf(order: FeeOrder, supplierAmount: number): number {
  return round2(Math.max(0, num(supplierAmount)) * (1 + orderFeeBps(order) / 10000))
}

/** One unit as the buyer pays for it. For display; totals come from `buyerPayable`. */
export function buyerUnitPrice(order: FeeOrder, unitPrice: number): number {
  return buyerShareOf(order, unitPrice)
}
