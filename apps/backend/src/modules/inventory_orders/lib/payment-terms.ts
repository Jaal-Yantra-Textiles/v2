import { foldOrderCharges, orderPayableCeiling, type OrderCharge } from "./order-charges"
import { qualityGate, type QualityCheckLike } from "./quality-check"

/**
 * When a supplier may be paid for an inventory order (#2315).
 *
 * 🔴 ONE place, for the same reason as `order-charges.ts`: the payable offer
 * (`payable-inventory-orders`) and the submit guard
 * (`assessInventoryOrderClaims`) both ask this function, so a screen can never
 * offer an advance the guard then refuses — or the reverse.
 *
 * PURE, so the money decision is testable without a database.
 */

export const PAYMENT_TERMS = ["on_receipt", "advance"] as const
export type PaymentTerms = (typeof PAYMENT_TERMS)[number]

export type OrderPaymentTerms = {
  payment_terms?: PaymentTerms | string | null
  advance_percent?: number | string | null
  is_sample?: boolean | null
  /** Goods ordered, and the tax/shipping/discount beside them. Both are money the limit is built from. */
  total_price?: number | string | null
  charges?: OrderCharge[] | null
  /**
   * #2732 S1c — a producer's purchase. When set, the supplier may bill only
   * what our latest quality check allows (`quality-check.ts`). Callers must
   * fetch both fields; unfetched they read as "our own order" and are not gated,
   * so every caller that bills a producer purchase fetches them.
   */
  buyer_partner_id?: string | null
  quality_checks?: QualityCheckLike[] | null
}

/**
 * Why the limit is what it is — so a refusal can say which rule bit.
 *
 * - `received`: goods have arrived; what ARRIVED is billable (#1712).
 * - `sample`: a swatch order with no receipt recorded. It is billable in full;
 *   once a receipt exists it follows `received` like any other order.
 * - `advance`: nothing received yet, the order's terms allow this share early.
 * - `awaiting_receipt`: nothing received yet and the order is paid on receipt.
 */
export type BillableBasis =
  | "received"
  | "sample"
  | "advance"
  | "awaiting_receipt"
  // #2732 S1c — a producer's purchase, decided by our quality check.
  | "awaiting_quality_check"
  | "quality_passed"
  | "quality_partial_credit"
  | "quality_failed"

export type BillableLimit = {
  /** The most this order may have billed IN TOTAL, across every live claim. */
  limit: number
  basis: BillableBasis
  /** The advance share actually applied, 0 when the order is not `advance`. */
  advance_percent: number
}

const round = (value: number): number => Math.round(value * 100) / 100

/**
 * PURE: the advance share, clamped to 0–100.
 *
 * ⚠️ `0` is a real answer, not a missing one. An `advance` order with no
 * percent, or garbage in it, allows NOTHING early — it never falls back to
 * 100%, because an absent number defaulting to "pay it all now" is the one
 * failure here that sends money out of the door.
 */
export const orderAdvancePercent = (
  order: OrderPaymentTerms | null | undefined
): number => {
  if (order?.payment_terms !== "advance") return 0
  const raw = order.advance_percent
  if (raw === null || raw === undefined || raw === "") return 0
  const pct = Number(raw)
  if (!Number.isFinite(pct)) return 0
  return Math.min(100, Math.max(0, pct))
}

/**
 * What has arrived — the shape `valueInventoryOrderByReceipts` returns. Passed
 * whole, so no caller can hand over a quantity and forget what it was worth.
 */
export type ReceivedGoods = {
  received_quantity: number
  /** What the received units are worth at their agreed line prices. */
  total: number
  /** Every line arrived in full. */
  fully_received: boolean
  /** A receipt was recorded, even one later corrected back to nothing. */
  has_receipt: boolean
  /** The order's lines at their agreed prices, and how much of that arrived. */
  ordered_value: number
  received_of_ordered: number
}

/** PURE: how much of the ordered goods arrived, by value, 0 to 1. */
const receivedShare = (
  order: OrderPaymentTerms | null | undefined,
  received: ReceivedGoods
): number => {
  const whole = Math.max(received.ordered_value, Number(order?.total_price) || 0)
  return whole > 0 ? Math.min(1, received.received_of_ordered / whole) : 0
}

/**
 * PURE: the most the received goods justify billing (#1712, founder
 * 2026-12-29: a claim may be at most the value of goods actually received).
 *
 * - Everything arrived → the order's whole ceiling. The agreed total can differ
 *   from the sum of its line prices (₹35,000 agreed against ₹63,375 of lines),
 *   and once nothing is missing the agreed total is the answer.
 * - Part arrived → the received units at line prices, plus the same share of the
 *   order's tax and shipping as of its goods, by value (founder, 2026-12-29).
 *   This is the limit for ALL claims so far, not for one delivery, so nothing
 *   is lost to rounding: the last delivery moves it to the whole ceiling. The
 *   share is taken of the larger of the line prices and the agreed goods total,
 *   so a line with no price yet cannot make the rest look like everything.
 * - ⚠️ A discount or adjustment lowers the ceiling ONLY. An order settled short
 *   carries an adjustment for the very goods that never came; taking it off the
 *   received value as well would deduct the same goods twice.
 */
const receivedLimit = (
  order: OrderPaymentTerms | null | undefined,
  ceiling: number,
  received: ReceivedGoods
): number =>
  received.fully_received
    ? ceiling
    : round(
        Math.min(
          ceiling,
          Math.max(0, received.total) +
            foldOrderCharges(order?.charges).raises * receivedShare(order, received)
        )
      )

/**
 * PURE: how much this order may have billed IN TOTAL, given what has been
 * received. The one answer the offer, the create guard, the line edit, the
 * draft submit and the supplier's direct payment on a producer purchase use.
 *
 * An agreed advance outlives the first receipt: ₹5,000 of ₹10,000 allowed up
 * front does not shrink to ₹2,000 because ₹2,000 of cloth arrived. It is never
 * ADDED to the received value either — the larger of the two applies.
 */
export const orderBillableLimit = (
  order: OrderPaymentTerms | null | undefined,
  received: ReceivedGoods
): BillableLimit => {
  const ceiling = orderPayableCeiling(order, order?.charges)
  const receivedQuantity = received.received_quantity
  const advance_percent = orderAdvancePercent(order)
  const advanceLimit = round((ceiling * advance_percent) / 100)

  /**
   * 🔴 #2732 S1c — a producer's purchase is billable only once the goods have
   * ARRIVED and our quality check has decided. No advance, no sample bypass:
   * the producer's money is held by us until then. A partial credit lowers the
   * limit by the credit; a failed-and-returned order allows nothing.
   */
  const gate = qualityGate(order, ceiling)
  if (gate.gated) {
    if (!(receivedQuantity > 0)) {
      return { limit: 0, basis: "awaiting_receipt", advance_percent: 0 }
    }
    // Our check says the goods are GOOD, the receipts say how many came.
    return {
      limit: Math.min(gate.limit, receivedLimit(order, ceiling, received)),
      basis: gate.basis,
      advance_percent: 0,
    }
  }

  // Any receipt at all, and a sample is billed like other goods (founder, 2026-12-29).
  if (order?.is_sample && !received.has_receipt) {
    return { limit: ceiling, basis: "sample", advance_percent }
  }
  if (receivedQuantity > 0 || order?.is_sample) {
    return {
      limit: Math.max(advanceLimit, receivedLimit(order, ceiling, received)),
      basis: "received",
      advance_percent,
    }
  }
  if (advance_percent > 0) {
    return {
      limit: advanceLimit,
      basis: "advance",
      advance_percent,
    }
  }
  return { limit: 0, basis: "awaiting_receipt", advance_percent }
}

/**
 * PURE: what an amountless bill for this order comes to, after what is already
 * claimed. The payable list shows it and `create` bills it when no amount is
 * typed, so the two are the same number (#1616).
 *
 * Built from the RECEIPTS (or the advance before any), and never above the
 * limit. Tax, shipping and a typed total above the line prices are allowed by
 * the limit but not offered by default: a person states them.
 */
export const orderBillableOffer = (
  order: OrderPaymentTerms | null | undefined,
  received: ReceivedGoods,
  claimedTotal: number
): { amount: number; limit: BillableLimit; left: number } => {
  const terms = orderBillableLimit(order, received)
  const left = round(Math.max(0, terms.limit - claimedTotal))
  const base =
    terms.basis === "advance" ? terms.limit : Math.max(0, received.total)
  // An order with no readable total has no limit to apply (the guard skips it too).
  const priced = orderPayableCeiling(order, order?.charges) > 0
  const unclaimed = round(Math.max(0, base - claimedTotal))
  return {
    amount: priced || order?.buyer_partner_id ? Math.min(unclaimed, left) : unclaimed,
    limit: terms,
    left,
  }
}
