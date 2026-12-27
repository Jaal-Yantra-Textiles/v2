/**
 * PURE — one partner's monthly bill (#2732). No I/O: the run gathers the
 * inputs (lib/partner-bill-run.ts) and this decides every number, so the
 * money rules are unit-testable.
 *
 * Founder rules (2026-12-09):
 * - Bills go out on the 1st for the calendar month before.
 * - The plan fee is POSTPAID: each renewal in the month (a pending
 *   `subscription_payment` row the nightly expiry job writes) is billed.
 *   A yearly plan therefore bills ₹10,000 in its renewal month only.
 * - The 15% commission on sales the partner collected on their OWN payment
 *   account is billed monthly. Sales JYT collected already net their fee
 *   inside the payout and never appear here. The 2% payment charge is not
 *   billed on own-account sales: JYT never handled that money.
 * - Offers (free plan months, % off fees, fixed off) reduce the bill.
 * - What JYT owes the partner is taken first; a PayU link collects the rest.
 *
 * Shipping (founder 2026-12-11):
 * - Parcels JYT ships on orders the partner collected on their OWN payment
 *   account are billed at the courier cost. (On a JYT-collected sale JYT
 *   already holds the buyer's shipping charge, so nothing is billed.)
 * - The first SHIPMENTS_INCLUDED_PER_MONTH such parcels in a month are
 *   included, oldest first, if they weigh up to INCLUDED_SHIPMENT_MAX_KG.
 *   A heavier parcel is billed and does not use up an included one. A parcel
 *   with no recorded weight counts as within the limit: we never bill a
 *   weight we cannot show.
 * - Only parcels labelled on or after SHIPPING_BILLED_FROM are billed: the
 *   date partners were given notice for.
 */

export const BILL_CURRENCY = "inr"

/** Parcels a month a paid plan gets through JYT's shipping at no charge. */
export const SHIPMENTS_INCLUDED_PER_MONTH = 5
/** Heaviest parcel (kg) that can be one of the included shipments. */
export const INCLUDED_SHIPMENT_MAX_KG = 1
/** Parcels labelled before this are never billed (the notice date). */
export const SHIPPING_BILLED_FROM = "2027-01-01T00:00:00.000Z"

/** One parcel JYT booked on its courier account for this partner. */
export type BillShipment = {
  fulfillment_id: string
  order_id: string
  display_id?: number | null
  /** courier cost, in `currency_code` */
  amount: number
  currency_code: string
  carrier: string | null
  awb: string | null
  recorded_at: string | null
  weight_kg: number | null
  collected_by: "jyt" | "seller"
}

export type BillPlanRenewal = {
  /** subscription_payment id (pending) */
  payment_id: string
  subscription_id: string
  plan_name: string
  /** months this renewal covers: 1 monthly, 12 yearly */
  months: number
  amount: number
  currency_code: string
  period_start: string
}

export type BillFeeRow = {
  id: string
  order_id: string
  display_id?: number | null
  currency_code: string
  fee_amount: number
  commission_amount?: number | null
  payment_gateway_amount?: number | null
  status: string
  accrued_at: string | null
  /** who collected the buyer's money on this order */
  collected_by: "jyt" | "seller"
}

export type BillOffer = {
  id: string
  kind: "free_plan_months" | "fees_percent_off" | "fixed_off"
  value: number
  remaining: number | null
  status: string
  expires_at: string | null
  reason: string
}

export type BillLine =
  | { type: "plan"; label: string; amount: number; payment_id: string; subscription_id: string; months: number }
  | { type: "fee"; label: string; amount: number; fee_id: string; order_id: string }
  | { type: "discount"; label: string; amount: number; offer_id: string }
  | {
      type: "shipping"
      label: string
      /** what is billed: 0 for an included parcel */
      amount: number
      courier_cost: number
      included: boolean
      fulfillment_id: string
      order_id: string
      awb: string | null
      weight_kg: number | null
    }

export type OfferUse = {
  offer_id: string
  /** what the offer's `remaining` becomes (null = unchanged/unlimited) */
  remaining_after: number | null
  /** true when the offer is used up by this bill */
  used_up: boolean
}

export type ComputedBill = {
  currency_code: string
  plan_amount: number
  fees_amount: number
  /** courier cost of billed parcels (included ones are 0) */
  shipping_amount: number
  discount_amount: number
  /** plan + fees + shipping − discounts, never below 0 */
  total: number
  deducted_amount: number
  amount_due: number
  lines: BillLine[]
  offer_uses: OfferUse[]
  /** fee ids the bill claims (→ status `invoiced` when the bill is created) */
  fee_ids: string[]
  /** pending subscription payments the bill claims */
  plan_payment_ids: string[]
  /** fulfillments whose parcels this bill covers, billed or included */
  shipment_fulfillment_ids: string[]
  /** inputs skipped, with why — shown in the preview */
  skipped: { id: string; reason: string }[]
  /** nothing to bill: no renewal, no own-account fees, no parcels */
  empty: boolean
}

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100
const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** The commission part of a fee row (the 15%), never the 2% gateway part. */
export function commissionOf(fee: BillFeeRow): number {
  if (fee.commission_amount != null && Number.isFinite(Number(fee.commission_amount))) {
    return round2(num(fee.commission_amount))
  }
  return round2(Math.max(0, num(fee.fee_amount) - num(fee.payment_gateway_amount)))
}

/** Calendar month [start, end) in UTC that ends where `runAt`'s month begins. */
export function previousMonth(runAt: Date): { start: Date; end: Date } {
  const end = new Date(Date.UTC(runAt.getUTCFullYear(), runAt.getUTCMonth(), 1))
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 1, 1))
  return { start, end }
}

const inPeriod = (iso: string | null | undefined, start: Date, end: Date) => {
  if (!iso) return false
  const t = new Date(iso).getTime()
  return Number.isFinite(t) && t >= start.getTime() && t < end.getTime()
}

const fmtMonth = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" })

export function computePartnerBill(input: {
  period: { start: Date; end: Date }
  renewals: BillPlanRenewal[]
  fees: BillFeeRow[]
  /** parcels not on an earlier bill */
  shipments?: BillShipment[]
  /**
   * Included parcels this partner already used in the period somewhere else:
   * maker orders on the JYT link decide theirs when the order is placed
   * (#3062). The allowance is ONE count, so the bill starts from here.
   */
  included_already?: number
  offers: BillOffer[]
  /** money JYT owes the partner right now (INR), before this bill */
  owed_now: number
  /** credits already open against the partner (INR) — not double-counted */
  open_credits: number
  /** INR per unit of a currency; `inr` is always 1 */
  rates: Record<string, number>
  now?: Date
}): ComputedBill {
  const { start, end } = input.period
  const now = input.now ?? new Date()
  const skipped: { id: string; reason: string }[] = []
  const toInr = (amount: number, currency: string): number | null => {
    const c = String(currency || BILL_CURRENCY).toLowerCase()
    if (c === BILL_CURRENCY) return round2(amount)
    const r = input.rates[c]
    return r && r > 0 ? round2(amount * r) : null
  }

  const lines: BillLine[] = []

  // ── Plan renewals in the period ──────────────────────────────────────
  const planLines: Extract<BillLine, { type: "plan" }>[] = []
  for (const r of input.renewals) {
    if (!inPeriod(r.period_start, start, end)) {
      skipped.push({ id: r.payment_id, reason: "renewal outside this month" })
      continue
    }
    const inr = toInr(num(r.amount), r.currency_code)
    if (inr == null) {
      skipped.push({ id: r.payment_id, reason: `no rate for ${r.currency_code}` })
      continue
    }
    if (inr <= 0) continue
    const months = Math.max(1, Math.round(num(r.months)) || 1)
    planLines.push({
      type: "plan",
      label: `${r.plan_name} from ${fmtMonth(r.period_start)}${months === 12 ? " (1 year)" : ""}`,
      amount: inr,
      payment_id: r.payment_id,
      subscription_id: r.subscription_id,
      months,
    })
  }
  lines.push(...planLines)

  // ── Own-account commission accrued in the period ─────────────────────
  const feeLines: Extract<BillLine, { type: "fee" }>[] = []
  for (const f of input.fees) {
    if (f.status !== "accrued") {
      skipped.push({ id: f.id, reason: `fee is ${f.status}` })
      continue
    }
    if (!inPeriod(f.accrued_at, start, end)) {
      skipped.push({ id: f.id, reason: "fee outside this month" })
      continue
    }
    if (f.collected_by !== "seller") {
      skipped.push({ id: f.id, reason: "JYT collected this sale; the fee comes off its payout" })
      continue
    }
    const inr = toInr(commissionOf(f), f.currency_code)
    if (inr == null) {
      skipped.push({ id: f.id, reason: `no rate for ${f.currency_code}` })
      continue
    }
    if (inr <= 0) continue
    feeLines.push({
      type: "fee",
      label: `15% on order ${f.display_id != null ? `#${f.display_id}` : f.order_id}`,
      amount: inr,
      fee_id: f.id,
      order_id: f.order_id,
    })
  }
  lines.push(...feeLines)

  // ── Parcels JYT shipped on own-account orders ────────────────────────
  const shipLines: Extract<BillLine, { type: "shipping" }>[] = []
  const billedFrom = new Date(SHIPPING_BILLED_FROM).getTime()
  const eligible = (input.shipments || [])
    .filter((p) => {
      if (!inPeriod(p.recorded_at, start, end)) {
        skipped.push({ id: p.fulfillment_id, reason: "parcel outside this month" })
        return false
      }
      if (new Date(p.recorded_at as string).getTime() < billedFrom) {
        skipped.push({ id: p.fulfillment_id, reason: "parcel before shipping was billed" })
        return false
      }
      if (p.collected_by !== "seller") {
        skipped.push({ id: p.fulfillment_id, reason: "JYT collected this sale and holds the buyer's shipping" })
        return false
      }
      return true
    })
    .sort((a, b) => new Date(a.recorded_at as string).getTime() - new Date(b.recorded_at as string).getTime())
  let includedUsed = Math.max(0, Math.floor(Number(input.included_already) || 0))
  for (const p of eligible) {
    const cost = toInr(num(p.amount), p.currency_code)
    if (cost == null) {
      skipped.push({ id: p.fulfillment_id, reason: `no rate for ${p.currency_code}` })
      continue
    }
    const ref = p.display_id != null ? `#${p.display_id}` : p.order_id
    const light = p.weight_kg == null || p.weight_kg <= INCLUDED_SHIPMENT_MAX_KG
    const included = light && includedUsed < SHIPMENTS_INCLUDED_PER_MONTH
    if (included) includedUsed++
    const kg = p.weight_kg != null ? `, ${round2(p.weight_kg)} kg` : ""
    shipLines.push({
      type: "shipping",
      label: included
        ? `Shipping, order ${ref}${kg}: included (${includedUsed} of ${SHIPMENTS_INCLUDED_PER_MONTH})`
        : `Shipping, order ${ref}${kg}${light ? "" : `: over ${INCLUDED_SHIPMENT_MAX_KG} kg`}`,
      amount: included ? 0 : cost,
      courier_cost: cost,
      included,
      fulfillment_id: p.fulfillment_id,
      order_id: p.order_id,
      awb: p.awb,
      weight_kg: p.weight_kg,
    })
  }
  lines.push(...shipLines)

  const plan_amount = round2(planLines.reduce((s, l) => s + l.amount, 0))
  const fees_amount = round2(feeLines.reduce((s, l) => s + l.amount, 0))
  const shipping_amount = round2(shipLines.reduce((s, l) => s + l.amount, 0))

  // ── Offers ───────────────────────────────────────────────────────────
  const live = input.offers.filter(
    (o) =>
      o.status === "active" &&
      (o.remaining == null || o.remaining > 0) &&
      (!o.expires_at || new Date(o.expires_at).getTime() > now.getTime())
  )
  const offer_uses: OfferUse[] = []
  const discounts: Extract<BillLine, { type: "discount" }>[] = []
  let planLeft = plan_amount
  let feesLeft = fees_amount

  // 1. Free plan months: waive renewals month by month. A monthly renewal
  //    takes one free month; a yearly one takes up to 12, pro rata.
  const monthsUnwaived = new Map(planLines.map((pl) => [pl.payment_id, pl.months]))
  for (const o of live.filter((x) => x.kind === "free_plan_months")) {
    const startMonths = o.remaining ?? Math.max(0, Math.round(o.value))
    let monthsLeft = startMonths
    let waived = 0
    for (const pl of planLines) {
      if (monthsLeft <= 0) break
      const open = monthsUnwaived.get(pl.payment_id) ?? 0
      const take = Math.min(monthsLeft, open)
      if (take <= 0) continue
      waived += (pl.amount / pl.months) * take
      monthsUnwaived.set(pl.payment_id, open - take)
      monthsLeft -= take
    }
    waived = round2(Math.min(waived, planLeft))
    if (waived <= 0) continue
    planLeft = round2(planLeft - waived)
    const usedMonths = startMonths - monthsLeft
    discounts.push({
      type: "discount",
      label: `${usedMonths} free month${usedMonths === 1 ? "" : "s"}: ${o.reason}`,
      amount: waived,
      offer_id: o.id,
    })
    offer_uses.push({ offer_id: o.id, remaining_after: monthsLeft, used_up: monthsLeft <= 0 })
  }

  // 2. % off the commission.
  for (const o of live.filter((x) => x.kind === "fees_percent_off")) {
    const pct = Math.min(100, Math.max(0, num(o.value)))
    const off = round2(Math.min(feesLeft, (fees_amount * pct) / 100))
    if (off <= 0) continue
    feesLeft = round2(feesLeft - off)
    discounts.push({ type: "discount", label: `${pct}% off fees: ${o.reason}`, amount: off, offer_id: o.id })
    const after = o.remaining == null ? null : o.remaining - 1
    offer_uses.push({ offer_id: o.id, remaining_after: after, used_up: after != null && after <= 0 })
  }

  // 3. Fixed amount off whatever is left, once.
  for (const o of live.filter((x) => x.kind === "fixed_off")) {
    const left = round2(planLeft + feesLeft)
    const off = round2(Math.min(left, Math.max(0, num(o.value))))
    if (off <= 0) continue
    // take it from fees first, then plan (only the total matters)
    const fromFees = Math.min(feesLeft, off)
    feesLeft = round2(feesLeft - fromFees)
    planLeft = round2(planLeft - (off - fromFees))
    discounts.push({ type: "discount", label: `₹${off} off: ${o.reason}`, amount: off, offer_id: o.id })
    offer_uses.push({ offer_id: o.id, remaining_after: 0, used_up: true })
  }
  lines.push(...discounts)

  const discount_amount = round2(discounts.reduce((s, d) => s + d.amount, 0))
  const total = round2(Math.max(0, plan_amount + fees_amount + shipping_amount - discount_amount))

  // ── Take from what JYT owes first ────────────────────────────────────
  const available = round2(Math.max(0, num(input.owed_now) - num(input.open_credits)))
  const deducted_amount = round2(Math.min(total, available))
  const amount_due = round2(total - deducted_amount)

  return {
    currency_code: BILL_CURRENCY,
    plan_amount,
    fees_amount,
    shipping_amount,
    discount_amount,
    total,
    deducted_amount,
    amount_due,
    lines,
    offer_uses,
    fee_ids: feeLines.map((l) => l.fee_id),
    plan_payment_ids: planLines.map((l) => l.payment_id),
    shipment_fulfillment_ids: shipLines.map((l) => l.fulfillment_id),
    skipped,
    empty: planLines.length === 0 && feeLines.length === 0 && shipLines.length === 0,
  }
}
