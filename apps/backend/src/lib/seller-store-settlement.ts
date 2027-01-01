/**
 * Paying a SELLER for sales on their own store (gap 1 of #2732).
 *
 * When a seller's store takes payment through JYT's gateway, JYT holds the
 * buyer's money. Until now nothing ever paid the seller their share of it.
 *
 * The rule (founder, 2026-12-07):
 *   - EVERY sale JYT collected on the seller's store is settled, whether the
 *     seller shipped it or a maker drop-shipped it.
 *   - It becomes payable 7 days after the order is fully DELIVERED, so a
 *     return can still be raised before money leaves JYT.
 *   - The seller gets the items' price (after discounts, before tax), less
 *     the maker's pay on drop-ship lines, less anything refunded to the
 *     buyer, less the store fee JYT accrued on the order (`partner_fee`:
 *     payment gateway + commission, default 2% + 15%; founder 2026-12-07,
 *     "deduct from payout"). The buyer's shipping charge pays the courier and
 *     tax is JYT's to remit, so neither is the seller's.
 *   - Less the shipping shortfall (founder 2026-12-11): when JYT booked the
 *     courier and its cost is more than the buyer paid for shipping, the
 *     difference comes off the payout. Only parcels labelled from
 *     SHIPPING_BILLED_FROM (the notice date) count.
 *   - A refund AFTER the seller was paid is recovered from their next payout
 *     (founder 2026-12-07): `recoverOverpaidStoreSale` opens a partner credit
 *     for the overpaid amount, which staff apply to the next payout.
 *
 * A sale paid into the seller's OWN payment account, or in cash at their own
 * pickup point (`lib/pickup-cash.ts`), is theirs already:
 * `collected_by: "seller"`, nothing payable. When the buyer paid part to each
 * (a payment link after an edit), the seller's part comes off their share
 * (`seller_has`, `lib/payments/collected-by.ts`). Cash there that nobody can place is
 * `check_payment`: listed, not payable, until staff say who holds it.
 *
 * Store credit (founder 2026-12-23, `lib/store-credit`):
 *   - JYT's NETWORK credit is JYT's money. It never lowers the seller's share
 *     (the share is worked out from the items, not from what the buyer paid),
 *     and the fee is accrued on the order before it.
 *   - The seller's OWN credit comes off their share (`partner_credit`), like a
 *     coupon they gave.
 *   - Network credit spent on a sale the SELLER collected: the buyer paid the
 *     seller the order less the credit, so JYT owes the seller the credit
 *     (`credit_owed`). That sale becomes payable for exactly that amount.
 *
 * Paid out as payment-submission lines with `source_type = "store_sale"`,
 * keyed by `order_id`; claims are summed per order exactly like drop-ship.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import partnerStoresLink from "../links/partner-stores-link"
import { PAYMENT_SUBMISSIONS_MODULE } from "../modules/payment_submissions"
import { PARTNER_BILLING_MODULE } from "../modules/partner_billing"
import { computeRetailSplitFee } from "../modules/partner_billing/compute-fee"
import { resolveRetailFeeRates } from "../modules/partner_billing/resolve-fee-rate"
import { INTERNAL_PAYMENTS_MODULE } from "../modules/internal_payments"
import { listPartnerSubmissionItems } from "../workflows/payment_submissions/lib/run-claims"
import { readDropshipState } from "./dropship"
import {
  DROPSHIP_PAY_KEY,
  lineGoodsValue,
  supplierPayForLine,
  supplierPayRuleOf,
  readPaidOutside,
  type PaidOutside,
  type SupplierPaySnapshot,
} from "./dropship-supplier-pay"
import { applyRate, fetchExchangeRate } from "./fx/exchange-rate"
import { SHIPPING_BILLED_FROM } from "./partner-bill"
import { withHeldDeposits } from "./buying-requests/order-deposit"
import { COLLECTED_BY_FIELDS, collectedSplit, jytPaysMaker, type CollectedSplit } from "./payments/collected-by"
import { pickupCashHolders } from "./pickup-cash"
import { ORDER_CREDIT_FIELDS, creditUseByOrder } from "./store-credit/redemptions"
import type { OrderCreditUse } from "./store-credit/rules"
import { readShippingCharges } from "../modules/partner_billing/shipping-ledger"

/** Days after full delivery before a sale is paid out (the return window). */
export const SELLER_SETTLEMENT_HOLD_DAYS = 7
/** How far back sales are looked for. */
const LOOKBACK_DAYS = 365

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const round2 = (n: number) => Math.round(n * 100) / 100

export type StoreSaleStatus =
  /** Not every item has reached the buyer yet. */
  | "awaiting_delivery"
  /** Delivered; inside the return window. */
  | "return_window"
  /** Delivered and past the window: payable. */
  | "payable"
  /** Paid into the seller's own account, or in cash at their pickup point: nothing for JYT to pay. */
  | "seller_collected"
  /** Cash at the seller's pickup point, and nothing says whether the seller or JYT has it: staff decide. */
  | "check_payment"

export type StoreSaleLine = {
  line_id: string
  title: string
  quantity: number
  /** Price after discounts, before tax, INR. */
  goods: number
  /** The maker's pay for a drop-ship line, INR (0 otherwise). */
  maker_pay: number
  /** `goods − maker_pay`, INR. */
  amount: number
}

export type StoreSaleSettlement = {
  order_id: string
  display_id: number | null
  store_name: string | null
  /** The order's own currency; every money figure below is INR. */
  order_currency: string
  fx_rate: number
  delivered_at: string | null
  /** When the return window closes. Null until fully delivered. */
  releasable_at: string | null
  status: StoreSaleStatus
  collected_by: "jyt" | "seller" | "unsure"
  goods: number
  maker_pay: number
  refunded: number
  /** The store fee JYT accrued on the order (gateway + commission), INR. */
  fee: number
  /** Courier cost JYT paid beyond the buyer's shipping charge, INR. */
  shipping: number
  /** The seller's OWN store credit the buyer spent on the order, INR. Comes off the share. */
  partner_credit: number
  /** JYT's network credit the buyer spent on the order, INR. Does NOT come off the share. */
  network_credit: number
  /** Network credit on a sale the seller collected: JYT owes the seller this, INR. */
  credit_owed: number
  /** The buyer paid JYT and the seller a part each: the seller's part, INR. Comes off the share. */
  seller_has: number
  /** What the seller is owed for the order in total. */
  amount: number
  /** Already on live (not rejected) payouts. */
  claimed: number
  /** `amount − claimed` once `status` is "payable"; otherwise 0. */
  payable: number
  lines: StoreSaleLine[]
}

/** When every item is delivered, the latest delivery time; else null. */
export function fullyDeliveredAt(order: any): string | null {
  const items = order?.items || []
  if (!items.length) return null
  const live = (order?.fulfillments || []).filter((f: any) => f && !f.canceled_at)
  if (!live.length) return null

  const hasDetail = items.every((i: any) => i?.detail && i.detail.delivered_quantity != null)
  const allDelivered = hasDetail
    ? items.every((i: any) => num(i.detail.delivered_quantity) >= num(i.quantity))
    : live.every((f: any) => !!f.delivered_at)
  if (!allDelivered) return null

  const times = live.map((f: any) => f.delivered_at).filter(Boolean).map((d: any) => new Date(d).getTime())
  if (!times.length) return null
  return new Date(Math.max(...times)).toISOString()
}

/** Money refunded to the buyer, in the order's currency. */
export function refundedAmount(order: any): number {
  let total = 0
  for (const pc of order?.payment_collections || []) {
    for (const p of pc?.payments || []) {
      if (!p || p.canceled_at) continue
      for (const r of p.refunds || []) total += num(r?.amount)
    }
  }
  return round2(total)
}

/**
 * PURE — what one order is worth to the seller, before claims.
 * `makerPay` gives the maker's INR pay per drop-ship line id.
 */
export function settleStoreSale(
  order: any,
  ctx: {
    fxRate: number
    makerPay: Map<string, number>
    now?: Date
    holdDays?: number
    collectedBy?: "jyt" | "seller" | "unsure"
    /** Who holds the money, payment by payment (`collectedSplit`). Read off the order when left out. */
    split?: CollectedSplit
    /** The store fee on the order, INR. */
    fee?: number
    /** The shipping shortfall on the order, INR (`shippingShortfall`). */
    shipping?: number
    /** Store credit spent on the order, in the ORDER currency (`creditUseByOrder`). */
    credit?: OrderCreditUse
  }
): Omit<StoreSaleSettlement, "claimed" | "payable" | "store_name"> {
  const now = ctx.now ?? new Date()
  const hold = ctx.holdDays ?? SELLER_SETTLEMENT_HOLD_DAYS
  const split: CollectedSplit = ctx.collectedBy
    ? { by: ctx.collectedBy === "seller" ? "seller" : "jyt", jyt: 0, seller: 0 }
    : ctx.split ?? collectedSplit(order)
  const collectedBy = ctx.collectedBy ?? (split.by === "seller" ? "seller" : "jyt")
  const both = split.by === "both"
  const jytHolds = applyRate(split.jyt, ctx.fxRate)
  const sellerHas = both ? applyRate(split.seller, ctx.fxRate) : 0
  // Part of the money each, and JYT's part is too small for the maker's pay:
  // the seller pays the maker, so nothing comes off their share for it.
  const fullMakerPay = [...ctx.makerPay.values()].reduce((t, v) => t + num(v), 0)
  const jytPays = !both || jytPaysMaker(split, jytHolds, fullMakerPay)

  const lines: StoreSaleLine[] = (order?.items || []).map((i: any) => {
    const goods = applyRate(lineGoodsValue(i), ctx.fxRate)
    const maker = jytPays ? round2(ctx.makerPay.get(String(i?.id)) ?? 0) : 0
    return {
      line_id: String(i?.id),
      title: [i?.product_title || i?.title || "Item", i?.variant_title].filter(Boolean).join(" · "),
      quantity: num(i?.quantity),
      goods,
      maker_pay: maker,
      amount: round2(goods - maker),
    }
  })
  const goods = round2(lines.reduce((s, l) => s + l.goods, 0))
  const makerPay = round2(lines.reduce((s, l) => s + l.maker_pay, 0))
  const refunded = applyRate(refundedAmount(order), ctx.fxRate)
  const fee = round2(num(ctx.fee))
  const shipping = round2(Math.max(0, num(ctx.shipping)))
  const partnerCredit = applyRate(Math.max(0, num(ctx.credit?.partner_funded)), ctx.fxRate)
  const networkCredit = applyRate(Math.max(0, num(ctx.credit?.jyt_funded)), ctx.fxRate)
  // Only what the record says JYT owes: network credit, in this seller's
  // store, on a payment the seller collected.
  const creditOwed =
    collectedBy === "seller" ? applyRate(Math.max(0, num(ctx.credit?.jyt_owes_partner)), ctx.fxRate) : 0
  const share = goods - makerPay - refunded - fee - shipping - partnerCredit
  // What the seller already has is not paid again, and JYT never pays out more than it holds.
  const owed = both ? Math.min(share - sellerHas, jytHolds - makerPay + networkCredit) : share
  const amount = creditOwed > 0 ? creditOwed : round2(Math.max(0, owed))

  const deliveredAt = fullyDeliveredAt(order)
  const releasableAt = deliveredAt
    ? new Date(new Date(deliveredAt).getTime() + hold * 86400000).toISOString()
    : null

  let status: StoreSaleStatus
  // A seller-collected sale owes nothing, unless JYT's credit paid part of it.
  if (collectedBy === "seller" && !(creditOwed > 0)) status = "seller_collected"
  else if (collectedBy === "unsure") status = "check_payment"
  else if (!deliveredAt) status = "awaiting_delivery"
  else if (now.getTime() < new Date(releasableAt!).getTime()) status = "return_window"
  else status = "payable"

  return {
    order_id: order.id,
    display_id: order.display_id ?? null,
    order_currency: String(order.currency_code || "inr").toLowerCase(),
    fx_rate: ctx.fxRate,
    delivered_at: deliveredAt,
    releasable_at: releasableAt,
    status,
    collected_by: collectedBy,
    goods,
    maker_pay: makerPay,
    refunded,
    fee,
    shipping,
    partner_credit: partnerCredit,
    network_credit: networkCredit,
    credit_owed: creditOwed,
    seller_has: sellerHas,
    amount,
    lines,
  }
}

/**
 * PURE — what JYT paid the courier on this order beyond the buyer's shipping
 * charge, in the ORDER currency. Counts only charges in the order currency
 * (the ledger stores converted ones that way) labelled on or after
 * SHIPPING_BILLED_FROM. A seller on their own courier has no charge lines,
 * so owes nothing here.
 */
export function shippingShortfall(order: any, feeRows: any[]): number {
  const from = new Date(SHIPPING_BILLED_FROM).getTime()
  const cur = String(order?.currency_code || "inr").toUpperCase()
  const courier = (feeRows || [])
    .flatMap((f) => readShippingCharges({ ...f, currency_code: f?.currency_code || cur }))
    .filter((c) => c.currency_code === cur && c.recorded_at && new Date(c.recorded_at).getTime() >= from)
    .reduce((t, c) => t + num(c.amount), 0)
  if (!(courier > 0)) return 0
  const buyerPaid = (order?.shipping_methods || []).reduce((t: number, m: any) => t + num(m?.amount), 0)
  return round2(Math.max(0, courier - buyerPaid))
}

/**
 * PURE — the sales channels that are unambiguously ONE partner's own store.
 *
 * A channel counts for a partner only when every store using it as its
 * default is linked to that partner and to no one else. A channel shared with
 * an unlinked store (JYT's own house store) or with another partner's store is
 * nobody's: settling it would pay a seller for JYT's or another seller's sales.
 */
export function sellerChannels(
  partnerId: string,
  stores: Array<{ id: string; name?: string | null; default_sales_channel_id?: string | null }>,
  links: Array<{ partner_id: string; store_id: string }>
): Map<string, string | null> {
  const ownersByStore = new Map<string, Set<string>>()
  for (const l of links) {
    if (!l?.store_id || !l?.partner_id) continue
    if (!ownersByStore.has(l.store_id)) ownersByStore.set(l.store_id, new Set())
    ownersByStore.get(l.store_id)!.add(l.partner_id)
  }
  const byChannel = new Map<string, Array<{ name: string | null; owners: Set<string> }>>()
  for (const s of stores) {
    const ch = s?.default_sales_channel_id
    if (!ch) continue
    if (!byChannel.has(ch)) byChannel.set(ch, [])
    byChannel.get(ch)!.push({ name: s.name ?? null, owners: ownersByStore.get(s.id) ?? new Set() })
  }
  const mine = new Map<string, string | null>()
  for (const [ch, list] of byChannel) {
    const ok = list.every((s) => s.owners.size === 1 && s.owners.has(partnerId))
    if (ok) mine.set(ch, list[0].name)
  }
  return mine
}

const ORDER_FIELDS = [
  "id",
  "display_id",
  "status",
  "canceled_at",
  "currency_code",
  "sales_channel_id",
  "metadata",
  "items.id",
  "items.product_id",
  "items.title",
  "items.product_title",
  "items.variant_title",
  "items.quantity",
  "items.unit_price",
  "items.is_tax_inclusive",
  "items.adjustments.amount",
  "items.tax_lines.rate",
  "items.detail.delivered_quantity",
  "shipping_methods.amount",
  "fulfillments.id",
  "fulfillments.delivered_at",
  "fulfillments.canceled_at",
  ...COLLECTED_BY_FIELDS,
  // Store credit spent on the order (`creditUseByOrder`).
  ...ORDER_CREDIT_FIELDS.filter((f) => f.startsWith("credit_lines.") || f === "customer_id"),
]

/**
 * Fold a partner's payout lines into what each store-sale order has had paid.
 *
 * - `claims`: live `store_sale` lines per order (rejected payouts excluded).
 * - `paidElsewhere` (#2815): orders a live payout of ANOTHER kind names by
 *   `order_id` — before store-sale lines existed, a seller's store order was
 *   paid as one run line on that order (Devdaru #5002: ₹8,974, the seller's net
 *   after commission and shipping). That payout settled the sale, so the
 *   order is not payable again; counting it only by `store_sale` lines put
 *   #5002 back on "Who to pay" as ₹17,999 and it was recorded paid twice.
 *
 * Only lines from BEFORE store-sale lines existed (`STORE_SALE_LINES_SINCE`)
 * count that way: since then a seller's own runs on their store order are
 * billed as run lines beside a store-sale line, and a ₹1,100 stitching bill
 * must not hide a ₹10,000 sale.
 *
 * PURE.
 */
export const STORE_SALE_LINES_SINCE = "2026-12-07T00:00:00.000Z"

export function foldStoreSaleClaims(items: any[]): {
  claims: Map<string, number>
  paidElsewhere: Set<string>
} {
  const claims = new Map<string, number>()
  const paidElsewhere = new Set<string>()
  for (const item of items || []) {
    if (!item?.order_id) continue
    if (item?.submission?.status === "Rejected") continue
    if (item?.source_type === "store_sale") {
      claims.set(item.order_id, round2((claims.get(item.order_id) ?? 0) + num(item.amount)))
    } else {
      const at = item?.created_at ? new Date(item.created_at).toISOString() : null
      if (at && at < STORE_SALE_LINES_SINCE) paidElsewhere.add(String(item.order_id))
    }
  }
  return { claims, paidElsewhere }
}

async function storeSaleClaimState(
  container: any,
  partnerId: string,
  options?: { excludeSubmissionId?: string }
) {
  const service: any = container.resolve(PAYMENT_SUBMISSIONS_MODULE)
  const items = await listPartnerSubmissionItems(service, partnerId, options)
  return foldStoreSaleClaims(items || [])
}

/** Live payout claims per store-sale order (rejected payouts excluded). */
export async function storeSaleClaimsByOrder(
  container: any,
  partnerId: string,
  options?: { excludeSubmissionId?: string }
): Promise<Map<string, number>> {
  return (await storeSaleClaimState(container, partnerId, options)).claims
}

/**
 * The maker's pay per drop-ship line: the figure locked on the order when the
 * maker accepted, else priced now from the product's rule.
 */
async function makerPayByLine(order: any, productMeta: Map<string, any>, fxRate: number): Promise<Map<string, number>> {
  const pay = new Map<string, number>()
  const makerOf = new Map<string, string>()
  const snap = (order?.metadata as any)?.[DROPSHIP_PAY_KEY] as SupplierPaySnapshot | undefined
  if (snap?.lines?.length) {
    for (const l of snap.lines) {
      pay.set(String(l.line_id), num(l.amount))
      makerOf.set(String(l.line_id), String(snap.partner_id))
    }
  } else {
    // A maker who declined this order (#3096 gap 3) is not paid for it, so its
    // lines carry no maker pay and the fee is on the seller's whole sale.
    const declined = new Set(
      (Array.isArray((order?.metadata as any)?.dropship_declines) ? (order.metadata as any).dropship_declines : [])
        .map((d: any) => String(d?.partner_id || ""))
        .filter(Boolean)
    )
    for (const i of order?.items || []) {
      const meta = productMeta.get(i?.product_id)
      const state = readDropshipState(meta)
      if (!state) continue
      if (state.supplier_partner_id && declined.has(String(state.supplier_partner_id))) continue
      pay.set(String(i.id), supplierPayForLine(i, supplierPayRuleOf(meta), fxRate).amount)
      if (state.supplier_partner_id) makerOf.set(String(i.id), String(state.supplier_partner_id))
    }
  }
  return applyPaidOutside(pay, makerOf, readPaidOutside(order?.metadata))
}

/**
 * PURE — the fee row an order of this total WOULD accrue at placement (the
 * same split the `order.placed` subscriber writes), for working out a
 * seller's share before the order exists.
 */
export function prospectiveFeeRow(orderTotal: number, gatewayBps: number, commissionBps: number) {
  const split = computeRetailSplitFee(orderTotal, gatewayBps, commissionBps)
  return {
    fee_type: "retail_split",
    status: "accrued",
    order_total: orderTotal,
    payment_gateway_bps: gatewayBps,
    payment_gateway_amount: split.payment_gateway_amount,
    commission_bps: commissionBps,
    commission_amount: split.commission_amount,
    fee_amount: split.total_amount,
  }
}

/**
 * PURE — what the seller would earn on these items if the order were placed
 * now with no store credit of their own on it: the same `storeFeeFor` and
 * `settleStoreSale` the payout uses (items before tax, less the maker's pay,
 * less JYT's fee; tax and shipping are never the seller's). INR.
 */
export function sellerEarningsOn(
  sale: { id?: string; currency_code?: string | null; items?: any[] },
  ctx: { orderTotal: number; gatewayBps: number; commissionBps: number; makerPay: Map<string, number>; fxRate: number }
): number {
  const row = prospectiveFeeRow(ctx.orderTotal, ctx.gatewayBps, ctx.commissionBps)
  const fee = applyRate(storeFeeFor(sale, [row], ctx.makerPay, ctx.fxRate), ctx.fxRate)
  return settleStoreSale(
    { id: sale.id ?? "cart", currency_code: sale.currency_code, items: sale.items ?? [] },
    { fxRate: ctx.fxRate, makerPay: ctx.makerPay, fee, collectedBy: "jyt" }
  ).amount
}

/**
 * What this store's partner would earn on a CART: the cap on how much of
 * their OWN store credit the cart can carry (`partnerCreditCap`). The cart's
 * items must carry `CART_EARNINGS_FIELDS`. `orderTotal` is the cart total
 * before any store credit.
 */
export const CART_EARNINGS_FIELDS = [
  "items.id",
  "items.product_id",
  "items.unit_price",
  "items.quantity",
  "items.is_tax_inclusive",
  "items.adjustments.amount",
  "items.tax_lines.rate",
]

export async function sellerEarningsOnCart(
  container: any,
  cart: { id: string; currency_code?: string | null; items?: any[] },
  partnerId: string,
  orderTotal: number
): Promise<number> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const productIds = Array.from(new Set((cart.items || []).map((i: any) => i?.product_id).filter(Boolean)))
  const productMeta = new Map<string, any>()
  if (productIds.length) {
    const { data: products } = await query.graph({ entity: "product", fields: ["id", "metadata"], filters: { id: productIds } })
    for (const p of products || []) productMeta.set(p.id, p.metadata)
  }
  const currency = String(cart.currency_code || "inr").toLowerCase()
  const fxRate = currency === "inr" ? 1 : await fetchExchangeRate(currency, "inr")
  const makerPay = await makerPayByLine({ items: cart.items || [], metadata: null }, productMeta, fxRate)
  const { gateway_bps, commission_bps } = await resolveRetailFeeRates(container, { partnerId })
  return sellerEarningsOn(cart, { orderTotal, gatewayBps: gateway_bps, commissionBps: commission_bps, makerPay, fxRate })
}

/**
 * PURE — the maker's pay per line once money paid to them outside JYT is
 * counted (`readPaidOutside`):
 *   - paid by the SELLER: the seller already settled with the maker, so none
 *     of that maker's pay comes off the seller's share;
 *   - paid by JYT: what the maker actually got comes off the share, when it is
 *     more than the computed pay (spread over that maker's lines by value).
 */
export function applyPaidOutside(
  pay: Map<string, number>,
  makerOf: Map<string, string>,
  outside: PaidOutside[]
): Map<string, number> {
  const out = new Map(pay)
  const byMaker = new Map<string, { jyt: number; seller: boolean }>()
  for (const p of outside) {
    const m = byMaker.get(p.partner_id) ?? { jyt: 0, seller: false }
    if (p.paid_by_party === "seller") m.seller = true
    else m.jyt = round2(m.jyt + p.amount)
    byMaker.set(p.partner_id, m)
  }
  for (const [maker, paid] of byMaker) {
    const lines = [...out.keys()].filter((id) => makerOf.get(id) === maker)
    if (!lines.length) continue
    if (paid.seller) {
      for (const id of lines) out.set(id, 0)
      continue
    }
    const computed = round2(lines.reduce((t, id) => t + (out.get(id) ?? 0), 0))
    if (!(paid.jyt > computed)) continue
    let left = paid.jyt
    lines.forEach((id, n) => {
      const share =
        n === lines.length - 1
          ? round2(left)
          : round2(computed > 0 ? ((out.get(id) ?? 0) / computed) * paid.jyt : paid.jyt / lines.length)
      out.set(id, share)
      left = round2(left - share)
    })
  }
  return out
}

/**
 * Sales on this partner's own store(s) with what JYT owes them for each.
 *
 * Default: only orders with something payable now. `includePending` adds the
 * ones still awaiting delivery or inside the return window (and the
 * seller-collected ones); `includePaid` adds fully claimed ones.
 */
export async function listStoreSaleSettlements(
  container: any,
  partnerId: string,
  opts: {
    orderId?: string
    includePending?: boolean
    includePaid?: boolean
    excludeSubmissionId?: string
    now?: Date
  } = {}
): Promise<StoreSaleSettlement[]> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

  const [{ data: links }, { data: stores }] = await Promise.all([
    query.graph({ entity: partnerStoresLink.entryPoint, fields: ["partner_id", "store_id"] }),
    query.graph({ entity: "store", fields: ["id", "name", "default_sales_channel_id"] }),
  ])
  const channels = sellerChannels(partnerId, stores || [], links || [])
  if (!channels.size) return []

  const filters: Record<string, any> = { sales_channel_id: Array.from(channels.keys()) }
  if (opts.orderId) filters.id = opts.orderId
  else filters.created_at = { $gte: new Date(Date.now() - LOOKBACK_DAYS * 86400000).toISOString() }

  const { data: orders } = await query.graph({
    entity: "order",
    fields: ORDER_FIELDS,
    filters,
    pagination: { take: 1000, order: { created_at: "DESC" } },
  })
  const live = (orders || []).filter((o: any) => o && o.status !== "canceled" && !o.canceled_at)
  if (!live.length) return []
  await withHeldDeposits(container, live)

  const productIds = Array.from(
    new Set(live.flatMap((o: any) => (o.items || []).map((i: any) => i.product_id)).filter(Boolean))
  )
  const productMeta = new Map<string, any>()
  if (productIds.length) {
    const { data: products } = await query.graph({
      entity: "product",
      fields: ["id", "metadata"],
      filters: { id: productIds },
    })
    for (const p of products || []) productMeta.set(p.id, p.metadata)
  }

  const fx = new Map<string, number>([["inr", 1]])
  const rateFor = async (currency: string) => {
    const c = currency.toLowerCase()
    if (!fx.has(c)) fx.set(c, await fetchExchangeRate(c, "inr"))
    return fx.get(c)!
  }

  const { claims, paidElsewhere } = await storeSaleClaimState(container, partnerId, {
    excludeSubmissionId: opts.excludeSubmissionId,
  })
  const fees = await storeFeesByOrder(container, partnerId, live.map((o: any) => o.id))
  const credit = await creditUseByOrder(container, live)
  const pickupCash = await pickupCashHolders(container, live.map((o: any) => o.id))

  const rows: StoreSaleSettlement[] = []
  for (const order of live) {
    const fxRate = await rateFor(String(order.currency_code || "inr"))
    const makerPay = await makerPayByLine(order, productMeta, fxRate)
    const fee = applyRate(storeFeeFor(order, fees.get(order.id) ?? [], makerPay, fxRate), fxRate)
    const shipping = applyRate(shippingShortfall(order, fees.get(order.id) ?? []), fxRate)
    const base = settleStoreSale(order, {
      fxRate,
      makerPay,
      fee,
      shipping,
      now: opts.now,
      credit: credit.get(order.id),
      ...(pickupCash.get(order.id) === "unsure"
        ? { collectedBy: "unsure" as const }
        : { split: collectedSplit(order, { cashAtSellerPickup: pickupCash.get(order.id) === "seller" }) }),
    })
    const claimed = claims.get(order.id) ?? 0
    // #2815 — settled by an older payout of another kind: nothing more is owed.
    const settledElsewhere = paidElsewhere.has(order.id)
    const payable =
      base.status === "payable" && !settledElsewhere
        ? round2(Math.max(0, base.amount - claimed))
        : 0

    // A sale nobody can place is shown until staff do: a payout must not go missing quietly.
    const undecided = base.status === "check_payment" && !settledElsewhere && claimed < base.amount
    if (base.status !== "payable" && !opts.includePending && !undecided) continue
    if (base.status === "payable" && !(payable > 0) && !opts.includePaid) continue

    rows.push({ ...base, store_name: channels.get(order.sales_channel_id) ?? null, claimed, payable })
  }
  return rows
}

/**
 * The store fee accrued on each order (order currency): the `partner_fee`
 * row's `fee_amount` (gateway + commission). Waived or reversed fees are not
 * deducted. Its `shipping_amount` is not either: the buyer's shipping charge
 * already sits with JYT and is never part of the seller's share.
 */
export async function storeFeesByOrder(container: any, partnerId: string, orderIds: string[]) {
  const out = new Map<string, any[]>()
  if (!orderIds.length) return out
  let billing: any
  try {
    billing = container.resolve(PARTNER_BILLING_MODULE)
  } catch {
    return out
  }
  const rows: any[] = await billing.listPartnerFees({ partner_id: partnerId, order_id: orderIds }, { take: 5000 })
  for (const r of rows || []) {
    if (r?.status === "waived" || r?.status === "reversed") continue
    out.set(String(r.order_id), [...(out.get(String(r.order_id)) ?? []), r])
  }
  return out
}

/** PURE — what a line's buyer paid in the order currency, tax included, after discounts. */
function lineGross(item: any): number {
  const gross = Math.max(
    0,
    num(item?.unit_price) * num(item?.quantity) - (item?.adjustments || []).reduce((t: number, a: any) => t + num(a?.amount), 0)
  )
  if (item?.is_tax_inclusive) return gross
  const rate = (item?.tax_lines || []).reduce((t: number, x: any) => t + num(x?.rate), 0)
  return gross * (1 + rate / 100)
}

/**
 * PURE — the store fee deducted from a seller's share, in the ORDER currency.
 *
 * The accrued `partner_fee` charges gateway + commission on the whole order
 * total. On a drop-ship line that would swallow the seller's whole 15–20% cut,
 * so (founder 2026-12-07) the COMMISSION on a drop-ship line is charged on the
 * seller's cut only (goods − maker pay); the gateway part stays on the full
 * order. A legacy single-rate `commission` row is deducted as accrued.
 *
 * `makerPay` is INR per line; `fxRate` converts order currency → INR.
 */
export function storeFeeFor(order: any, feeRows: any[], makerPay: Map<string, number>, fxRate: number): number {
  let total = 0
  for (const r of feeRows || []) {
    if (r?.fee_type !== "retail_split" || r?.commission_bps == null) {
      total += num(r?.fee_amount)
      continue
    }
    const gateway = r?.payment_gateway_amount != null ? num(r.payment_gateway_amount) : (num(r.order_total) * num(r.payment_gateway_bps)) / 10000
    let base = num(r.order_total)
    for (const i of order?.items || []) {
      if (!makerPay.has(String(i?.id))) continue
      const goods = lineGoodsValue(i)
      const maker = fxRate > 0 ? num(makerPay.get(String(i.id))) / fxRate : 0
      base = base - lineGross(i) + Math.max(0, goods - maker)
    }
    total += gateway + (Math.max(0, base) * num(r.commission_bps)) / 10000
  }
  return round2(total)
}

/**
 * PURE — what the fee ledger row SHOULD say for this order: the same figure the
 * payout deducts (`storeFeeFor`). Returns null when the row already matches,
 * or is not a split fee that can move (legacy `commission`, not `accrued`).
 */
export function correctedFeeRow(
  order: any,
  row: any,
  makerPay: Map<string, number>,
  fxRate: number
): { fee_amount: number; commission_amount: number; payment_gateway_amount: number; commission_base: number } | null {
  if (!row || row.status !== "accrued") return null
  if (row.fee_type !== "retail_split" || row.commission_bps == null) return null
  const gateway =
    row.payment_gateway_amount != null
      ? num(row.payment_gateway_amount)
      : (num(row.order_total) * num(row.payment_gateway_bps)) / 10000
  const fee = storeFeeFor(order, [row], makerPay, fxRate)
  const commission = round2(fee - gateway)
  const bps = num(row.commission_bps)
  const commission_base = bps > 0 ? round2((commission * 10000) / bps) : 0
  if (Math.abs(fee - num(row.fee_amount)) < 0.005) return null
  return { fee_amount: fee, commission_amount: commission, payment_gateway_amount: round2(gateway), commission_base }
}

/**
 * The fee LEDGER follows the payout (founder 2026-12-07): on a drop-ship line
 * the 15% is charged on the seller's cut (goods − maker pay), not the whole
 * order. `partner_fee` was accrued at placement on the whole order total, so
 * the fee screens showed 17% while the payout deducted less. Call this
 * whenever the maker's pay is fixed or revised (accept, label, order edit) and
 * once at placement; it rewrites only `accrued` split rows, keeping the
 * original figure in `metadata.accrued_fee_amount`. Best-effort, never throws.
 */
export type FeeLedgerChange = { id: string; order_id: string; before: number; after: number; commission_after: number }

export async function syncStoreFeeLedger(
  container: any,
  orderId: string,
  opts: { dryRun?: boolean } = {}
): Promise<FeeLedgerChange[]> {
  try {
    const billing: any = container.resolve(PARTNER_BILLING_MODULE)
    const rows: any[] = await billing.listPartnerFees({ order_id: orderId }, { take: 50 })
    const live = (rows || []).filter((r) => r?.status === "accrued" && r?.fee_type === "retail_split")
    if (!live.length) return []

    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: orders } = await query.graph({ entity: "order", fields: ORDER_FIELDS, filters: { id: orderId } })
    const order = orders?.[0]
    if (!order) return []
    const productIds = Array.from(new Set((order.items || []).map((i: any) => i.product_id).filter(Boolean)))
    const productMeta = new Map<string, any>()
    if (productIds.length) {
      const { data: products } = await query.graph({ entity: "product", fields: ["id", "metadata"], filters: { id: productIds } })
      for (const p of products || []) productMeta.set(p.id, p.metadata)
    }
    const currency = String(order.currency_code || "inr").toLowerCase()
    const fxRate = currency === "inr" ? 1 : await fetchExchangeRate(currency, "inr")
    const makerPay = await makerPayByLine(order, productMeta, fxRate)

    const changed: FeeLedgerChange[] = []
    for (const row of live) {
      const next = correctedFeeRow(order, row, makerPay, fxRate)
      if (!next) continue
      changed.push({ id: row.id, order_id: orderId, before: num(row.fee_amount), after: next.fee_amount, commission_after: next.commission_amount })
      if (opts.dryRun) continue
      const meta = (row.metadata as any) || {}
      await billing.updatePartnerFees({
        id: row.id,
        fee_amount: next.fee_amount,
        commission_amount: next.commission_amount,
        metadata: {
          ...meta,
          accrued_fee_amount: meta.accrued_fee_amount ?? num(row.fee_amount),
          commission_base: next.commission_base,
          commission_on_seller_cut: makerPay.size > 0,
          synced_at: new Date().toISOString(),
        },
      })
    }
    return changed
  } catch (e: any) {
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      ?.warn?.(`[store-fee] could not sync the fee ledger for ${orderId}: ${e?.message ?? e}`)
    return []
  }
}

export const STORE_SALE_CREDIT_KEY = "store_sale_order_id"

/**
 * A refund (or cancel) on a store sale the seller was ALREADY paid for: the
 * payouts now exceed what the order is worth to them. Open a partner credit
 * for the difference, so staff take it off the seller's next payout (founder
 * 2026-12-07). Credits are never netted silently (`partner_credit`), so this
 * records the debt; applying it stays a deliberate act.
 *
 * Idempotent per order: only the part not already covered by this order's
 * open or applied credits is added. Returns the new credit, or null.
 */
export async function recoverOverpaidStoreSale(container: any, orderId: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: orders } = await query.graph({
    entity: "order",
    fields: ["id", "display_id", "status", "canceled_at", "sales_channel_id"],
    filters: { id: orderId },
  })
  const order = orders?.[0]
  if (!order?.sales_channel_id) return null

  const [{ data: links }, { data: stores }] = await Promise.all([
    query.graph({ entity: partnerStoresLink.entryPoint, fields: ["partner_id", "store_id"] }),
    query.graph({ entity: "store", fields: ["id", "name", "default_sales_channel_id"] }),
  ])
  const owners = Array.from(new Set<string>((links || []).map((l: any) => String(l.partner_id)))).filter((pid) =>
    sellerChannels(pid, stores || [], links || []).has(order.sales_channel_id)
  )
  if (owners.length !== 1) return null
  const partnerId = owners[0]

  const claimed = (await storeSaleClaimsByOrder(container, partnerId)).get(orderId) ?? 0
  if (!(claimed > 0)) return null
  const canceled = order.status === "canceled" || !!order.canceled_at
  const [row] = canceled
    ? []
    : await listStoreSaleSettlements(container, partnerId, { orderId, includePending: true, includePaid: true })
  const worth = row ? row.amount : 0
  const over = round2(claimed - worth)
  if (!(over > 0.005)) return null

  const payments: any = container.resolve(INTERNAL_PAYMENTS_MODULE)
  const prior: any[] = await payments.listPartnerCredits({}, { take: 5000 })
  const covered = round2(
    (prior || [])
      .filter((c) => c?.status !== "Cancelled" && (c?.metadata as any)?.[STORE_SALE_CREDIT_KEY] === orderId)
      .reduce((t, c) => t + num(c.amount), 0)
  )
  const add = round2(over - covered)
  if (!(add > 0.005)) return null

  const created = await payments.createPartnerCredits({
    amount: add,
    currency_code: "inr",
    source_type: "overpayment",
    reason:
      `Store sale #${order.display_id ?? orderId} was refunded after the seller was paid: ` +
      `₹${claimed} paid out, now worth ₹${worth}. Recover ₹${add} from the next payout.`,
    metadata: { [STORE_SALE_CREDIT_KEY]: orderId, claimed, worth },
  })
  const credit = Array.isArray(created) ? created[0] : created
  const link: any = container.resolve(ContainerRegistrationKeys.LINK)
  await link.create({
    partner: { partner_id: partnerId },
    [INTERNAL_PAYMENTS_MODULE]: { partner_credit_id: credit.id },
  })
  return { partner_id: partnerId, credit_id: credit.id, amount: add }
}
