/**
 * #2732 Flow B — what JYT pays a drop-ship SUPPLIER for an order they shipped.
 *
 * A producer's store sells a supplier's item and the supplier ships it to the
 * buyer (see `lib/dropship.ts`). The buyer pays us. The supplier is owed:
 *
 *   - `cut`   — the line's goods value LESS the seller's cut (15–20 %, default
 *               20 %). Goods value = what the buyer paid for the item after
 *               discounts and WITHOUT tax, converted to INR.
 *   - `fixed` — a fixed INR price per piece, set by the seller per product.
 *
 * The rule lives on the product (`metadata.dropship.supplier_pay`); products
 * enabled before this existed read as the default cut.
 *
 * ## When it is owed
 *
 * Once the shipment is SHIPPED (fulfillment `shipped_at`, or delivered). Not
 * when the label is booked: a booked label the courier never collected is not
 * a delivery we owe for.
 *
 * ## Locked at accept / label
 *
 * The amount is computed and written onto the ORDER (`metadata
 * .dropship_supplier_pay`) the first time the supplier accepts or books the
 * label, with the exchange rate used. Changing the product's rule afterwards
 * never re-prices an order already in flight. An order fulfilled from the point
 * without either step (an admin by hand) is priced live when it is listed.
 *
 * ## Never paid twice
 *
 * A payout line (`source_type: "dropship"`, `order_id`) claims the order's
 * amount. What is payable is the locked amount less every live claim; the
 * payout workflow refuses a line above that.
 */
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { PAYMENT_SUBMISSIONS_MODULE } from "../modules/payment_submissions"
import { listPartnerSubmissionItems } from "../workflows/payment_submissions/lib/run-claims"
import { readDropshipState } from "./dropship"
import { pickupCashHolders } from "./pickup-cash"
import { loadSupplierShipments, type SupplierShipment } from "./dropship-supplier"
import { containerMakerOrderDeps, makerPayHold, makerSideOrders, type MakerOrderRow } from "./jyt-link-maker-orders"
import {
  DEFAULT_SUPPLIER_PAY,
  normalizeSupplierPayRule,
  type SupplierPayRule,
} from "./dropship-supplier-pay-rule"
import { applyRate, fetchExchangeRate } from "./fx/exchange-rate"
import { withHeldDeposits } from "./buying-requests/order-deposit"
import { COLLECTED_BY_FIELDS, collectedSplit, jytPaysMaker } from "./payments/collected-by"

export * from "./dropship-supplier-pay-rule"

/** order.metadata key holding the locked amount. */
export const DROPSHIP_PAY_KEY = "dropship_supplier_pay"

export type SupplierPayLine = {
  line_id: string
  product_id: string | null
  title: string
  quantity: number
  rule: SupplierPayRule
  /** Goods value in the order's currency (after discounts, ex tax). Null for `fixed`. */
  goods_value: number | null
  /** What the supplier is owed for this line, INR. */
  amount: number
}

export type SupplierPaySnapshot = {
  partner_id: string
  location_id: string
  order_currency: string
  /** order currency → INR. 1 for INR orders. */
  fx_rate: number
  lines: SupplierPayLine[]
  /** INR. */
  total: number
  fixed_at: string
  /** Each time a confirmed order edit changed the figure (gap 4 of #2732). */
  revisions?: Array<{ at: string; from_total: number; to_total: number }>
}

const round2 = (n: number) => Math.round(n * 100) / 100
const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

// ── pure ────────────────────────────────────────────────────────────────────

/** PURE — the rule a product's drop-ship state carries, or the default. */
export function supplierPayRuleOf(productMetadata: any): SupplierPayRule {
  const raw = readDropshipState(productMetadata)?.supplier_pay
  try {
    return normalizeSupplierPayRule(raw)
  } catch {
    return DEFAULT_SUPPLIER_PAY
  }
}

/**
 * PURE — what the buyer paid for one line's goods, in the order's currency:
 * `unit_price × quantity`, less discount adjustments, less tax when the price
 * included it.
 */
export function lineGoodsValue(item: any): number {
  const gross = num(item?.unit_price) * num(item?.quantity)
  const discount = (item?.adjustments || []).reduce((s: number, a: any) => s + num(a?.amount), 0)
  const afterDiscount = Math.max(0, gross - discount)
  if (!item?.is_tax_inclusive) return round2(afterDiscount)
  const rate = (item?.tax_lines || []).reduce((s: number, t: any) => s + num(t?.rate), 0)
  return round2(afterDiscount / (1 + rate / 100))
}

/** PURE — one line's supplier pay in INR. */
export function supplierPayForLine(item: any, rule: SupplierPayRule, fxRate: number): SupplierPayLine {
  const quantity = num(item?.quantity)
  const base = {
    line_id: String(item?.id),
    product_id: item?.product_id ?? null,
    title: [item?.product_title || item?.title || "Item", item?.variant_title].filter(Boolean).join(" · "),
    quantity,
    rule,
  }
  if (rule.mode === "fixed") {
    return { ...base, goods_value: null, amount: round2(rule.amount * quantity) }
  }
  const goods = lineGoodsValue(item)
  return { ...base, goods_value: goods, amount: applyRate(goods * (1 - rule.cut_percent / 100), fxRate) }
}

// ── reads / writes ──────────────────────────────────────────────────────────

const rateToInr = (currency: string) =>
  currency.toLowerCase() === "inr" ? Promise.resolve(1) : fetchExchangeRate(currency, "inr")

const ORDER_PAY_FIELDS = [
  "id",
  "currency_code",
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
  ...COLLECTED_BY_FIELDS,
]

/**
 * Who received the buyer's money for this order.
 *
 * A seller whose store takes payment into THEIR OWN account (their PayU
 * merchant key, their Stripe Connect account, their BTCPay store) keeps the
 * whole sale: JYT never held it, so JYT must not pay the maker out of its own
 * pocket. Each provider marks a partner-routed payment (`lib/payments/collected-by`).
 * An order paid partly to each reads as "jyt" here: JYT holds some of it. How
 * much is the seller's already is `collectedSplit`, which the payouts use.
 *
 * Cash carries no such mark. Cash handed over at the seller's own pickup point
 * is the seller's when `pickupCashHolders` says so. When it is `unsure`, the
 * lists ask staff first; everywhere else it reads as JYT's, so nothing is
 * billed or written off on a guess.
 * Courier cash on delivery comes to JYT.
 */
export function paymentCollectedBy(
  order: any,
  platformBtcpayStoreId: string | undefined = process.env.BTCPAY_SERVER_ID,
  cashAtSellerPickup = false
): "jyt" | "seller" {
  return collectedSplit(order, { platformBtcpayStoreId, cashAtSellerPickup }).by === "seller" ? "seller" : "jyt"
}

/** The locked snapshot on an order, if any. */
export function readSupplierPaySnapshot(orderMetadata: any): SupplierPaySnapshot | null {
  const s = (orderMetadata as any)?.[DROPSHIP_PAY_KEY]
  return s && typeof s === "object" && Array.isArray(s.lines) ? (s as SupplierPaySnapshot) : null
}

/**
 * Money already paid to a drop-ship maker OUTSIDE JYT for this order, e.g. a
 * bank transfer made before the drop-ship flow existed (Kamala #5024: Woven was
 * paid ₹5,664 directly on 2026-12-03). Stored on the order as
 * `metadata.supplier_payment`, one record or a list.
 *
 * `paid_by_party` says whose money it was:
 *   - "jyt" (the default when unstated, the cautious reading): JYT paid the
 *     maker, so the seller's share is reduced by it;
 *   - "seller": the seller paid the maker from their own pocket, so JYT
 *     deducts nothing for the maker from the seller's share.
 * Either way the maker is never owed it a second time.
 */
export const PAID_OUTSIDE_KEY = "supplier_payment"

export type PaidOutside = {
  partner_id: string
  amount: number
  paid_by_party: "jyt" | "seller"
  reference: string | null
  paid_on: string | null
}

/** PURE — the INR outside payments recorded on an order, optionally for one maker. */
export function readPaidOutside(orderMetadata: any, partnerId?: string): PaidOutside[] {
  const raw = (orderMetadata as any)?.[PAID_OUTSIDE_KEY]
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? [raw] : []
  const out: PaidOutside[] = []
  for (const r of list) {
    const pid = r?.supplier_partner_id ? String(r.supplier_partner_id) : ""
    const amount = round2(num(r?.amount))
    const currency = String(r?.currency_code || "inr").toLowerCase()
    if (!pid || !(amount > 0) || currency !== "inr") continue
    if (partnerId && pid !== partnerId) continue
    out.push({
      partner_id: pid,
      amount,
      paid_by_party: r?.paid_by_party === "seller" ? "seller" : "jyt",
      reference: r?.reference ? String(r.reference) : null,
      paid_on: r?.paid_on ? String(r.paid_on) : null,
    })
  }
  return out
}

/** Compute (never write) what the supplier is owed for a shipment, INR. */
export async function computeSupplierPay(
  container: any,
  partnerId: string,
  shipment: Pick<SupplierShipment, "order_id" | "ship_from">,
  order?: any,
  /** A re-price keeps the rule each product was locked at, and the locked rate. */
  keep?: { rules?: Map<string, SupplierPayRule>; fx_rate?: number }
): Promise<SupplierPaySnapshot> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  if (!order) {
    const { data } = await query.graph({ entity: "order", fields: ORDER_PAY_FIELDS, filters: { id: shipment.order_id } })
    order = data?.[0]
  }
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order ${shipment.order_id} not found`)

  const productIds = Array.from(new Set((order.items || []).map((i: any) => i.product_id).filter(Boolean)))
  const { data: products } = productIds.length
    ? await query.graph({ entity: "product", fields: ["id", "metadata"], filters: { id: productIds } })
    : { data: [] }
  const mine = new Map<string, SupplierPayRule>()
  for (const p of products || []) {
    const state = readDropshipState(p.metadata)
    if (state?.location_id === shipment.ship_from.location_id)
      mine.set(p.id, keep?.rules?.get(p.id) ?? supplierPayRuleOf(p.metadata))
  }

  const currency = String(order.currency_code || "inr").toLowerCase()
  const lines = (order.items || []).filter((i: any) => mine.has(i.product_id))
  // A fixed price is already rupees; only a cut needs the order's currency converted.
  const needsFx = currency !== "inr" && lines.some((i: any) => mine.get(i.product_id)!.mode === "cut")
  const fx_rate = !needsFx ? 1 : keep?.fx_rate && keep.fx_rate > 0 ? keep.fx_rate : await fetchExchangeRate(currency, "inr")

  const priced = lines.map((i: any) => supplierPayForLine(i, mine.get(i.product_id)!, fx_rate))
  return {
    partner_id: partnerId,
    location_id: shipment.ship_from.location_id,
    order_currency: currency,
    fx_rate,
    lines: priced,
    total: round2(priced.reduce((s: number, l: SupplierPayLine) => s + l.amount, 0)),
    fixed_at: new Date().toISOString(),
  }
}

/**
 * Lock the supplier's pay onto the order. Idempotent: an order already locked
 * keeps its figure. Called on accept and on label booking.
 */
export async function lockSupplierPay(
  container: any,
  partnerId: string,
  shipment: Pick<SupplierShipment, "order_id" | "ship_from">
): Promise<SupplierPaySnapshot> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "order", fields: ORDER_PAY_FIELDS, filters: { id: shipment.order_id } })
  const order = data?.[0]
  const existing = readSupplierPaySnapshot(order?.metadata)
  if (existing) return existing
  const snapshot = await computeSupplierPay(container, partnerId, shipment, order)
  const orders: any = container.resolve(Modules.ORDER)
  // Re-read metadata right before writing so an accept stamp written a moment
  // earlier is kept.
  const { data: fresh } = await query.graph({ entity: "order", fields: ["id", "metadata"], filters: { id: shipment.order_id } })
  await orders.updateOrders(shipment.order_id, {
    metadata: { ...((fresh?.[0]?.metadata as any) || {}), [DROPSHIP_PAY_KEY]: snapshot },
  })
  return snapshot
}

/**
 * `lockSupplierPay` that never fails the caller: accepting or booking must not
 * break because an exchange rate could not be fetched. An unlocked order is
 * priced live when it becomes payable.
 */
export async function lockSupplierPayBestEffort(
  container: any,
  partnerId: string,
  shipment: Pick<SupplierShipment, "order_id" | "ship_from">
): Promise<SupplierPaySnapshot | null> {
  try {
    return await lockSupplierPay(container, partnerId, shipment)
  } catch (e: any) {
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      ?.warn?.(`[dropship-pay] could not lock supplier pay on ${shipment.order_id}: ${e?.message ?? e}`)
    return null
  }
}

/**
 * Gap 4 of #2732 — an order edit confirmed AFTER the maker's pay was locked
 * (accept / label) re-prices it from the edited lines, so the maker is paid
 * for what they actually ship. Each line keeps the rule it was locked at (a
 * product's rule changed since does not reach this order) and the locked rate;
 * a product new to the order is priced by its current rule. The change is
 * logged in `revisions`. Orders not yet locked need nothing: they are priced
 * live. Returns null when nothing is locked or nothing changed.
 */
export async function reviseLockedSupplierPay(container: any, orderId: string): Promise<SupplierPaySnapshot | null> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "order", fields: ORDER_PAY_FIELDS, filters: { id: orderId } })
  const order = data?.[0]
  const locked = readSupplierPaySnapshot(order?.metadata)
  if (!order || !locked) return null

  const rules = new Map<string, SupplierPayRule>()
  for (const l of locked.lines) if (l.product_id && l.rule) rules.set(l.product_id, l.rule)
  const next = await computeSupplierPay(
    container,
    locked.partner_id,
    { order_id: orderId, ship_from: { location_id: locked.location_id } as any },
    order,
    { rules, fx_rate: locked.fx_rate }
  )
  const same =
    next.total === locked.total &&
    JSON.stringify(next.lines.map((l) => [l.line_id, l.quantity, l.amount])) ===
      JSON.stringify(locked.lines.map((l) => [l.line_id, l.quantity, l.amount]))
  if (same) return null

  const revised: SupplierPaySnapshot = {
    ...next,
    fixed_at: locked.fixed_at,
    revisions: [...(locked.revisions || []), { at: new Date().toISOString(), from_total: locked.total, to_total: next.total }],
  }
  const orders: any = container.resolve(Modules.ORDER)
  const { data: fresh } = await query.graph({ entity: "order", fields: ["id", "metadata"], filters: { id: orderId } })
  await orders.updateOrders(orderId, {
    metadata: { ...((fresh?.[0]?.metadata as any) || {}), [DROPSHIP_PAY_KEY]: revised },
  })
  return revised
}

export type PayableDropshipShipment = {
  order_id: string
  display_id: number | null
  seller_name: string | null
  fulfillment_id: string | null
  awb: string | null
  shipped_at: string | null
  delivered_at: string | null
  status: SupplierShipment["status"]
  currency: "inr"
  /** What the shipment is worth to the supplier, INR. */
  amount: number
  /** Already on live (not rejected) payouts. */
  claimed: number
  /** Paid to the maker outside JYT for this order (`readPaidOutside`), INR. */
  paid_outside: number
  /** `amount − claimed − paid_outside`, never below 0. */
  payable: number
  /** True when the figure is locked on the order; false = priced live now. */
  locked: boolean
  /**
   * Who took the buyer's money. "seller" = the seller's own payment account:
   * the seller pays the maker, so JYT owes nothing (`payable` is 0).
   */
  /** `unsure`: cash at the seller's pickup point that staff must place first (`set_order_cash_holder`). */
  collected_by: "jyt" | "seller" | "unsure"
  lines: SupplierPayLine[]
  /** `link`: an order from a seller's dedicated instance (#3062); `order_id` is the maker order's id. */
  source?: "link"
  /** The seller's own order number, for an instance order. */
  display_ref?: string | null
  /** #3062 — why an instance order's pay is not owed now: the parcel came back and is not settled, or the pay went back to the seller. */
  hold?: "return_open" | "pay_given_back" | null
}

/** Live payout claims per drop-ship order for this partner (rejected payouts excluded). */
export async function dropshipClaimsByOrder(
  container: any,
  partnerId: string,
  options?: { excludeSubmissionId?: string }
): Promise<Map<string, number>> {
  const service: any = container.resolve(PAYMENT_SUBMISSIONS_MODULE)
  const items = await listPartnerSubmissionItems(service, partnerId, options)
  const claims = new Map<string, number>()
  for (const item of items || []) {
    if (item?.source_type !== "dropship" || !item?.order_id) continue
    if (item?.submission?.status === "Rejected") continue
    claims.set(item.order_id, round2((claims.get(item.order_id) ?? 0) + num(item.amount)))
  }
  return claims
}

/**
 * The supplier's SHIPPED drop-ship orders with what we owe for each.
 * `include_paid` also returns fully claimed ones.
 */
export async function listPayableDropshipShipments(
  container: any,
  partnerId: string,
  opts: { orderId?: string; includePaid?: boolean; excludeSubmissionId?: string } = {}
): Promise<PayableDropshipShipment[]> {
  const claims = await dropshipClaimsByOrder(container, partnerId, { excludeSubmissionId: opts.excludeSubmissionId })
  // #3062 — orders this maker shipped for a seller on a dedicated instance sit in the same list.
  const fromInstances = await linkMakerPayables(container, partnerId, opts, claims)
  if (isLinkMakerOrderId(opts.orderId)) return fromInstances
  const shipments = (await loadSupplierShipments(container, partnerId, { orderId: opts.orderId })).filter(
    (s) => s.status === "shipped" || s.status === "delivered"
  )
  if (!shipments.length) return fromInstances

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: orders } = await query.graph({
    entity: "order",
    fields: ORDER_PAY_FIELDS,
    filters: { id: shipments.map((s) => s.order_id) },
  })
  await withHeldDeposits(container, orders || [])
  const orderById = new Map<string, any>((orders || []).map((o: any) => [o.id, o]))
  const pickupCash = await pickupCashHolders(container, shipments.map((s) => s.order_id))

  const rows: PayableDropshipShipment[] = []
  for (const s of shipments) {
    const order = orderById.get(s.order_id)
    const locked = readSupplierPaySnapshot(order?.metadata)
    const snap = locked ?? (await computeSupplierPay(container, partnerId, s, order))
    const claimed = claims.get(s.order_id) ?? 0
    const paidOutside = round2(readPaidOutside(order?.metadata, partnerId).reduce((t, p) => t + p.amount, 0))
    const cash = pickupCash.get(s.order_id)
    const owed = round2(Math.max(0, snap.total - claimed - paidOutside))
    // Nobody has said who holds the money: listed for staff, not paid and not dropped.
    const unsure = cash === "unsure" && owed > 0
    const split = collectedSplit(order, { cashAtSellerPickup: cash === "seller" })
    // Part of the money each: JYT pays the maker only out of what it holds.
    const jytHolds =
      split.by === "both"
        ? applyRate(split.jyt, await rateToInr(String(order?.currency_code || "inr")))
        : split.jyt
    const collectedBy = unsure ? "unsure" : jytPaysMaker(split, jytHolds, snap.total) ? "jyt" : "seller"
    const payable = collectedBy === "jyt" ? owed : 0
    if (!opts.includePaid && !(payable > 0) && !unsure) continue
    rows.push({
      order_id: s.order_id,
      display_id: s.display_id,
      seller_name: s.seller_name,
      fulfillment_id: s.shipment?.fulfillment_id ?? null,
      awb: s.shipment?.awb ?? null,
      shipped_at: s.shipment?.shipped_at ?? null,
      delivered_at: s.shipment?.delivered_at ?? null,
      status: s.status,
      currency: "inr",
      amount: snap.total,
      claimed,
      paid_outside: paidOutside,
      payable,
      locked: !!locked,
      collected_by: collectedBy,
      lines: snap.lines,
    })
  }
  return [...rows, ...fromInstances]
}

const isLinkMakerOrderId = (id: unknown) => String(id || "").startsWith("lmo_")

/** PURE — one shipped maker order as a payout row. The pay was fixed by the agreement when the order was sent. */
export function linkMakerPayableRow(
  row: MakerOrderRow,
  sellerName: string | null,
  claimed: number
): PayableDropshipShipment {
  const amount = round2(num(row.maker_pay))
  // The seller pays the maker directly (and the maker said so by booking the label): JYT owes nothing.
  const collectedBy = row.maker_paid_by === "jyt" ? ("jyt" as const) : ("seller" as const)
  const date = (v: unknown) => (v ? new Date(v as any).toISOString() : null)
  const hold = makerPayHold(row)
  return {
    source: "link",
    order_id: row.id,
    display_id: null,
    display_ref: row.display_ref ?? null,
    seller_name: sellerName,
    fulfillment_id: null,
    awb: row.awb ?? null,
    shipped_at: date(row.shipped_at),
    delivered_at: date(row.delivered_at),
    status: row.status === "delivered" ? "delivered" : "shipped",
    currency: "inr",
    amount,
    claimed,
    paid_outside: 0,
    // A parcel that came back is not paid out until staff settle the return;
    // pay given back to the seller is never owed.
    payable: collectedBy === "seller" || hold ? 0 : round2(Math.max(0, amount - claimed)),
    hold,
    locked: true,
    collected_by: collectedBy,
    lines: (row.lines || []).map((l) => ({
      line_id: l.item_id,
      product_id: null,
      title: l.title,
      quantity: Number(l.quantity) || 0,
      rule: { mode: "fixed", amount: round2(num(l.unit_price)) },
      goods_value: null,
      amount: round2(num(l.amount)),
    })),
  }
}

/** This maker's shipped orders from instance sellers, as payout rows. Owed only once the courier has the parcel. */
async function linkMakerPayables(
  container: any,
  partnerId: string,
  opts: { orderId?: string; includePaid?: boolean },
  claims: Map<string, number>
): Promise<PayableDropshipShipment[]> {
  if (opts.orderId && !isLinkMakerOrderId(opts.orderId)) return []
  let shipped: MakerOrderRow[]
  try {
    shipped = (await makerSideOrders(containerMakerOrderDeps(container), partnerId, { id: opts.orderId })).filter(
      (r) => r.status === "shipped" || r.status === "delivered" || (r.status === "returned" && !!r.shipped_at)
    )
  } catch {
    // An image without the link module has no such orders.
    return []
  }
  if (!shipped.length) return []
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: sellers } = await query.graph({
    entity: "partners",
    fields: ["id", "name"],
    filters: { id: Array.from(new Set(shipped.map((r) => r.partner_id))) },
  })
  const names = new Map<string, string>((sellers || []).map((p: any) => [p.id, p.name]))
  return shipped
    .map((r) => linkMakerPayableRow(r, names.get(r.partner_id) ?? null, claims.get(r.id) ?? 0))
    .filter((r) => opts.includePaid || r.payable > 0)
}
