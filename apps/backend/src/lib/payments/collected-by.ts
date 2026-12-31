import { isCodProvider } from "../cod/courier-cod"

/**
 * PURE: who received the buyer's money, payment by payment.
 *
 * One order can be paid in parts, and each part can land in a different
 * place: the checkout into JYT's account, the payment link after an edit into
 * the partner's own PayU, the rest in cash at their counter. JYT must never
 * pay out money the partner already has, so the parts are added up apart.
 *
 * Every provider's server code marks a payment that went to the partner:
 *   - PayU:           `partner_merchant_key`; on a dedicated server (paid
 *                     through JYT's link) `collected_by: "seller"`
 *   - Stripe Connect: `connect_account_id`
 *   - BTCPay:         `btcpay_store_id` that is not ours (BTCPAY_SERVER_ID)
 * Cash carries no mark: `pickupCashHolders` decides whose that is.
 */

/** On the payment's data, written by the PayU providers. A buyer cannot set it. */
export const COLLECTED_BY_KEY = "collected_by"

/**
 * Set on the payment COLLECTION of a PayU link JYT was paid through. Server
 * code only: no store or partner route writes a collection's metadata, while a
 * buyer can write their cart's, so a cart key alone is never proof.
 */
export const EXTERNAL_PAYMENT_KEY = "external_payment"
/** `captured_by` of a balance that was paid through a PayU link. */
export const PAYU_LINK_CAPTURED_BY = "payu_link"

/** What an order query must read for the functions below. */
export const COLLECTED_BY_FIELDS = [
  "payment_collections.id",
  "payment_collections.metadata",
  "payment_collections.payments.provider_id",
  "payment_collections.payments.data",
  "payment_collections.payments.amount",
  "payment_collections.payments.captured_at",
  "payment_collections.payments.canceled_at",
  "payment_collections.payments.captures.created_by",
  "payment_collections.payments.refunds.amount",
]

/**
 * On an order read through `withHeldDeposits`: the deposit paid before the
 * order, which is not one of its payments. `{ jyt, seller }`, order currency.
 */
export const HELD_DEPOSIT_KEY = "held_deposit"

type Part = { payment: any; collection: any }

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * The payments that count. An uncaptured one is dropped once captured money
 * covers it: cash on delivery that the buyer then paid by link instead.
 */
export function countedPayments(order: any): Part[] {
  const live: Part[] = (order?.payment_collections || []).flatMap((collection: any) =>
    (collection?.payments || []).filter((p: any) => p && !p.canceled_at).map((payment: any) => ({ payment, collection }))
  )
  const captured = live.reduce((t, { payment: p }) => t + (p.captured_at ? num(p.amount) : 0), 0)
  return live.filter(
    ({ payment: p }) => p.captured_at || p.amount == null || !(captured > 0) || captured + 0.005 < num(p.amount)
  )
}

/** Cash somebody took by hand, not a PayU link that the cash provider only records. */
export const isHandCashPart = ({ payment: p, collection }: Part): boolean =>
  isCodProvider(p.provider_id) &&
  !collection?.metadata?.[EXTERNAL_PAYMENT_KEY] &&
  !(p.captures || []).some((c: any) => c?.created_by === PAYU_LINK_CAPTURED_BY)

export type WhoCollectedOptions = {
  platformBtcpayStoreId?: string
  /** The order's hand cash is with the seller (`pickupCashHolders` said so). */
  cashAtSellerPickup?: boolean
}

function sellerHas(part: Part, opts: WhoCollectedOptions): boolean {
  const d = (part.payment.data || {}) as Record<string, unknown>
  if (d.partner_merchant_key || d.connect_account_id || d[COLLECTED_BY_KEY] === "seller") return true
  const btc = String(d.btcpay_store_id || "")
  if (btc && btc !== String(opts.platformBtcpayStoreId || "")) return true
  return Boolean(opts.cashAtSellerPickup) && isHandCashPart(part)
}

export type CollectedSplit = {
  by: "jyt" | "seller" | "both"
  /** What each still holds after refunds, in the order's currency. */
  jyt: number
  seller: number
}

/** Who holds the buyer's money for this order, and how much of it. Read the order through `withHeldDeposits`. */
export function collectedSplit(order: any, options: WhoCollectedOptions = {}): CollectedSplit {
  const opts = { platformBtcpayStoreId: process.env.BTCPAY_SERVER_ID, ...options }
  const sides = { jyt: 0, seller: 0 }
  const holds = { jyt: false, seller: false }
  const seen = { jyt: false, seller: false }
  for (const part of countedPayments(order)) {
    const side = sellerHas(part, opts) ? "seller" : "jyt"
    const p = part.payment
    const left = Math.max(0, num(p.amount) - (p.refunds || []).reduce((t: number, r: any) => t + num(r?.amount), 0))
    sides[side] = round2(sides[side] + left)
    seen[side] = true
    // A payment refunded in full leaves nobody holding anything.
    if (p.amount == null || left > 0.005) holds[side] = true
  }
  for (const side of ["jyt", "seller"] as const) {
    const deposit = num(order?.[HELD_DEPOSIT_KEY]?.[side])
    if (!(deposit > 0)) continue
    sides[side] = round2(sides[side] + deposit)
    holds[side] = true
  }
  const by =
    holds.seller && holds.jyt
      ? "both"
      : holds.seller || (!holds.jyt && seen.seller && !seen.jyt)
        ? "seller"
        : "jyt"
  return { by, ...sides }
}

/**
 * Who pays the maker when JYT and the seller each hold part of the money:
 * JYT when what it holds covers the maker's pay, else the seller, who has the
 * larger part. Both amounts in the same currency.
 */
export const jytPaysMaker = (split: CollectedSplit, jytHolds: number, makerPay: number): boolean =>
  split.by === "jyt" || (split.by === "both" && jytHolds + 0.005 >= makerPay)
