/**
 * #3062 — a JYT maker ships for a partner's dedicated instance.
 *
 * The buyer's order lives on the instance. For the lines a JYT maker makes and
 * ships, the instance asks JYT over the link (`/link/maker-orders`) and JYT
 * keeps a stand-in (`link_maker_order`), one per maker. Four rules this file
 * exists to keep:
 *
 *  1. PRICES COME FROM JYT. The instance sends an agreement id and a quantity,
 *     nothing else about money. What the maker is paid is copied from the
 *     agreement (`link_maker_item`) when the order is sent, and stays fixed.
 *  2. PAID, OR IT DOES NOT SHIP (founder, 26 Dec 2026). Who pays the maker is
 *     decided per order (`maker_paid_by`):
 *       - `partner` — the buyer's money is in the partner's own payment
 *         account, where JYT cannot reach it, so the partner pays the maker
 *         directly, outside JYT. The order is released at once; the maker
 *         simply does not book the label until they are paid, and booking it
 *         is their word that they were paid in full. JYT owes the maker
 *         nothing. The parcel still goes on JYT's courier account, so the
 *         COURIER cost alone is prepaid (founder, 26 Dec 2026: "no balance,
 *         no label"): the order is released when the deposit covers the
 *         courier estimate, and the real cost is taken when it ships.
 *         🔴 The label for such an order must NOT also be written as a billed
 *         `link_shipment`, or the partner pays for the courier twice.
 *       - `jyt` — JYT pays the maker: because the buyer's money came through
 *         JYT (see below), or because the agreement says the partner asked
 *         JYT to pay from their deposit. The order is `released` only when
 *         deposit + credit limit covers maker pay + the courier estimate;
 *         until then it is `awaiting_funds` and the maker never sees it. The
 *         credit limit starts at 0 and is raised by JYT staff as the partner
 *         builds a paying record.
 *  3. A REPEAT SEND CHANGES NOTHING. The instance retries until JYT answers,
 *     so the same order arrives more than once: one row per (partner, order
 *     ref, maker).
 *  4. THE PARTNER COMES FROM THE LINK TOKEN, never from the body: an instance
 *     can only use its own agreements and see its own orders and deposit.
 *
 * ## Paid automatically from the buyer's payment (founder, 26 Dec 2026)
 *
 * When the buyer paid through the JYT link and the money landed in JYT's own
 * PayU account (`link_payment.merchant = "jyt"`, captured), JYT already holds
 * it. The instance names that payment (`payment_txnid`) and JYT moves the
 * maker's share (maker pay + courier estimate, never more than the payment)
 * onto the deposit by itself, so the order is released with no manual top-up.
 * JYT checks the payment in its own records: a txnid that is not this
 * partner's, not captured, or paid into the partner's own PayU account funds
 * nothing and the order simply waits. A payment funds the deposit once, however
 * often the order is re-sent (`source_ref`).
 *
 * 🔴 Whoever builds the payout of the REST of a JYT-collected payment to the
 * partner must subtract the entries with that payment's `source_ref`.
 *
 * ## Included parcels
 *
 * The same allowance a partner has on JYT's monthly bill
 * (`SHIPMENTS_INCLUDED_PER_MONTH` parcels a month, each up to
 * `INCLUDED_SHIPMENT_MAX_KG`): for those the courier cost is on JYT, so
 * nothing is held or charged for it. Past the count, or heavier, the courier
 * cost is prepaid as above. A parcel whose weight is unknown counts as light,
 * as on the bill. When the order is sent the weight is the agreement's; the
 * REAL weight is recorded when the parcel ships (a label needs one) and
 * decides for good (founder, 26 Dec 2026): a parcel that turns out over the
 * limit is charged its courier cost even though nothing was held for it, and
 * one that turns out light takes an included place if the month has one left. 🔴 This count is separate from the bill's own: a partner
 * who ships both ways gets the allowance on each until the two are joined.
 *
 * ## Adding money
 *
 * The deposit grows three ways: JYT staff record money they received
 * (`recordDepositEntry`), the partner tops up by PayU into JYT's account
 * (`/link/deposit/topup`, credited by `creditDepositTopup` once PayU itself
 * confirms it), or the maker's share of a buyer payment JYT holds.
 *
 * Money set aside for an open order is the row's `held_amount`, not a ledger
 * entry: the deposit ledger (`link_deposit_entry`) only moves when money
 * really comes in, or a parcel ships.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"

import type { LinkCaller } from "./jyt-link"
import { INCLUDED_SHIPMENT_MAX_KG, SHIPMENTS_INCLUDED_PER_MONTH } from "./partner-bill"
import { JYT_LINK_MODULE } from "../modules/jyt_link"

/** `link_payment.metadata.purpose` of a PayU payment the partner made to add to their deposit. */
export const DEPOSIT_TOPUP_PURPOSE = "deposit_topup"

type Env = Record<string, string | undefined>

export type MakerOrderStatus =
  | "awaiting_funds"
  | "released"
  | "accepted"
  | "label_booked"
  | "shipped"
  | "delivered"
  | "returned"
  | "canceled"

/** Money is set aside for these. Before: nothing held yet. After: it has been charged. */
const HOLDING: MakerOrderStatus[] = ["released", "accepted", "label_booked"]
/** The instance may still change or withdraw the order: the maker has not started on it. */
const EDITABLE: MakerOrderStatus[] = ["awaiting_funds", "released"]
/** A cancel is still possible: no label exists yet. */
const CANCELABLE: MakerOrderStatus[] = ["awaiting_funds", "released", "accepted"]

export type MakerItemRow = {
  id: string
  partner_id: string
  maker_partner_id: string
  title: string
  unit_price: unknown
  courier_estimate?: unknown
  weight_grams?: number | null
  from_location_id?: string | null
  paid_by?: "partner" | "jyt" | null
  status: "active" | "paused"
}

export type MakerOrderLine = {
  item_id: string
  title: string
  quantity: number
  unit_price: number
  amount: number
}

export type MakerOrderAddress = {
  name: string
  phone: string
  email?: string
  address_1: string
  address_2?: string
  city: string
  state: string
  pincode: string
  country?: string
}

export type MakerOrderRow = {
  id: string
  partner_id: string
  instance_audience: string
  reference_id: string
  display_ref: string | null
  maker_partner_id: string
  status: MakerOrderStatus
  maker_paid_by?: "partner" | "jyt" | null
  maker_paid_confirmed_at?: Date | string | null
  stock_received_at?: Date | string | null
  stock_added?: boolean | null
  stock_note?: string | null
  ship_to: MakerOrderAddress
  lines: MakerOrderLine[]
  maker_pay: unknown
  courier_estimate: unknown
  weight_grams?: number | null
  courier_included?: boolean | null
  held_amount: unknown
  charged_amount?: unknown
  from_location_id?: string | null
  carrier?: string | null
  awb?: string | null
  tracking_url?: string | null
  released_at?: Date | string | null
  accepted_at?: Date | string | null
  shipped_at?: Date | string | null
  delivered_at?: Date | string | null
  canceled_at?: Date | string | null
  declined_at?: Date | string | null
  decline_reason?: string | null
  returned_at?: Date | string | null
  return_kind?: "rto" | "buyer_return" | null
  return_reason?: string | null
  return_settled_at?: Date | string | null
  return_charge?: unknown
  maker_pay_refunded?: boolean | null
  purpose?: "buyer_order" | "stock" | null
  cod_amount?: unknown
  cod_paid_on_amount?: unknown
  cod_paid_on_at?: Date | string | null
  cod_payout_ref?: string | null
  cod_paid_on_by?: string | null
  created_at?: Date | string | null
  metadata?: Record<string, any> | null
}

export type DepositEntryRow = {
  id: string
  partner_id: string
  kind: "deposit" | "charge" | "refund" | "adjustment"
  amount: unknown
  maker_order_id?: string | null
  source_ref?: string | null
  reason: string
  created_by?: string | null
}

/** A buyer payment JYT started over the link, as far as funding needs to know it. */
export type LinkPaymentForFunding = {
  txnid: string
  partner_id: string
  status: string
  merchant: string
  amount: unknown
  verified_amount?: unknown
  currency_code?: string | null
  metadata?: Record<string, any> | null
}

export type PaymentFunding = {
  txnid: string
  /** Rupees moved onto the deposit by THIS call. */
  funded: number
  /** Why nothing (more) was moved, in words; null when the payment covered the order. */
  reason: string | null
  /** True when JYT really holds this buyer's money: then JYT pays the maker. */
  held_by_jyt: boolean
}

export type MakerOrderDeps = {
  items: { list(filters: Record<string, unknown>): Promise<MakerItemRow[]> }
  orders: {
    list(filters: Record<string, unknown>): Promise<MakerOrderRow[]>
    create(row: Omit<MakerOrderRow, "id">): Promise<MakerOrderRow>
    update(id: string, patch: Partial<MakerOrderRow>): Promise<MakerOrderRow>
    /** Only an undo (a workflow's compensation) removes rows. */
    delete?(ids: string[]): Promise<void>
  }
  entries: {
    list(filters: Record<string, unknown>): Promise<DepositEntryRow[]>
    create(row: Omit<DepositEntryRow, "id"> & { currency_code?: string }): Promise<DepositEntryRow>
    delete?(ids: string[]): Promise<void>
  }
  /** A link payment by (partner, txnid), or null. Optional: without it no order is funded from a payment. */
  payment?(partnerId: string, txnid: string): Promise<LinkPaymentForFunding | null>
  /** How far below zero this partner's deposit may go. 0 when nothing is set. */
  creditLimit(partnerId: string): Promise<number>
  /** Store a new credit limit. Optional: only JYT staff routes need it. */
  saveCreditLimit?(partnerId: string, creditLimit: number, note: string | null): Promise<void>
  /** JYT's own store: never held back for want of a deposit. Optional: false when not wired. */
  isHouse?(partnerId: string): Promise<boolean>
  /** Mark (or unmark) a partner as JYT's own store. Optional: only JYT staff routes need it. */
  saveHouse?(partnerId: string, house: boolean): Promise<void>
  /** Runs `fn` alone for this key: two orders must never both spend the same deposit. */
  lock<T>(key: string, fn: () => Promise<T>): Promise<T>
  now?: () => Date
  env?: Env
}

export type PlaceMakerOrderInput = {
  /** The instance's own order id. With the maker, the key a repeat send is recognised by. */
  reference_id: string
  display_ref?: string
  /** The buyer's PayU payment, when it went through the JYT link. Checked on JYT, never trusted. */
  payment_txnid?: string
  /** Cash on delivery: rupees the maker's parcel collects from the buyer. */
  cod_amount?: number
  /** `stock`: the seller buys pieces for themselves, sent to their own address. */
  purpose?: "buyer_order" | "stock"
  to: MakerOrderAddress
  lines: Array<{ item_id: string; quantity: number }>
}

export type DepositPosition = {
  currency_code: "inr"
  /** Money in less money taken. */
  balance: number
  /** Set aside for orders the maker has not shipped yet. */
  held: number
  credit_limit: number
  /** What a new order can still use: balance + credit limit − held. */
  available: number
  /** JYT's own store: orders go out even when `available` is short; the charges still land on the ledger. */
  house: boolean
}

export const DEFAULT_COURIER_ESTIMATE_INR = 150

const round2 = (n: number) => Math.round(n * 100) / 100
const num = (v: unknown): number => {
  const raw = v && typeof v === "object" && "value" in (v as any) ? (v as any).value : v
  const n = Number(raw ?? 0)
  return Number.isFinite(n) ? n : 0
}
/**
 * What the deposit must cover before the maker is asked: the maker's pay when
 * JYT pays the maker, plus the courier unless the parcel is an included one.
 */
const needOf = (
  row: Pick<MakerOrderRow, "maker_paid_by" | "maker_pay" | "courier_estimate" | "courier_included">
) =>
  round2(
    (row.maker_paid_by === "jyt" ? num(row.maker_pay) : 0) + (row.courier_included ? 0 : num(row.courier_estimate))
  )

/** The calendar month in India a moment falls in, e.g. "2026-12". */
export function monthKeyIST(at: Date | string | null | undefined): string {
  const d = new Date(new Date(at ?? 0).getTime() + 5.5 * 3600 * 1000)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`
}

/** PURE — light enough to be an included parcel. Unknown weight counts as light, as on the monthly bill. */
export const isLightParcel = (weightGrams: number | null | undefined) =>
  weightGrams == null || weightGrams <= INCLUDED_SHIPMENT_MAX_KG * 1000
/** Everything that moves a partner's JYT balance runs under this lock. */
export const lockKey = (partnerId: string) => `jyt-link-deposit:${partnerId}`
const now = (deps: MakerOrderDeps) => (deps.now ? deps.now() : new Date())

const invalid = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)
const notAllowed = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message)

/** PURE — where a partner's deposit stands, from its ledger and its open orders. */
export function depositPosition(
  entries: Array<Pick<DepositEntryRow, "amount">>,
  orders: Array<Pick<MakerOrderRow, "status" | "held_amount">>,
  creditLimit: number,
  house = false
): DepositPosition {
  const balance = round2((entries || []).reduce((s, e) => s + num(e.amount), 0))
  const held = round2(
    (orders || []).filter((o) => HOLDING.includes(o.status)).reduce((s, o) => s + num(o.held_amount), 0)
  )
  const credit_limit = round2(Math.max(0, num(creditLimit)))
  return { currency_code: "inr", balance, held, credit_limit, available: round2(balance + credit_limit - held), house: !!house }
}

/** PURE — does the deposit cover `need`? JYT's own store is always covered. */
export const coversNeed = (position: Pick<DepositPosition, "house">, need: number, free: number) =>
  position.house || need <= free

async function loadPosition(deps: MakerOrderDeps, partnerId: string): Promise<DepositPosition> {
  const [entries, orders, creditLimit, house] = await Promise.all([
    deps.entries.list({ partner_id: partnerId }),
    deps.orders.list({ partner_id: partnerId }),
    deps.creditLimit(partnerId),
    deps.isHouse ? deps.isHouse(partnerId) : false,
  ])
  return depositPosition(entries, orders, creditLimit, house)
}

function courierEstimate(items: MakerItemRow[], env: Env | undefined): number {
  const fromEnv = Number(env?.JYT_LINK_COURIER_ESTIMATE)
  const fallback = Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : DEFAULT_COURIER_ESTIMATE_INR
  const set = items.map((i) => num(i.courier_estimate)).filter((n) => n > 0)
  // One parcel per maker: the dearest item's estimate covers it.
  return round2(set.length ? Math.max(...set) : fallback)
}

type MakerGroup = {
  maker_partner_id: string
  lines: MakerOrderLine[]
  maker_pay: number
  courier_estimate: number
  need: number
  from_location_id: string | null
  /** Parcel weight from the agreements; null when any piece has no weight recorded. */
  weight_grams: number | null
  /** What the agreements say. A buyer payment JYT holds turns `partner` into `jyt` for the order. */
  paid_by: "partner" | "jyt"
}

/**
 * PURE — the instance's lines, priced from the partner's OWN agreements and
 * split by maker. Refuses an agreement that is not this partner's (said the
 * same way as one that does not exist), or is paused.
 */
export function priceMakerLines(
  partnerId: string,
  items: MakerItemRow[],
  lines: PlaceMakerOrderInput["lines"],
  env?: Env
): MakerGroup[] {
  const mine = new Map(items.filter((i) => i.partner_id === partnerId).map((i) => [i.id, i]))
  const quantities = new Map<string, number>()
  for (const line of lines || []) {
    const quantity = Number(line?.quantity)
    if (!Number.isInteger(quantity) || quantity <= 0) throw invalid("Each line needs a whole quantity above zero.")
    const item = mine.get(line.item_id)
    if (!item) throw invalid(`${line.item_id} is not one of your maker items.`)
    if (item.status !== "active") throw notAllowed(`"${item.title}" is paused: the maker is not taking orders for it.`)
    if (!(num(item.unit_price) > 0)) throw notAllowed(`"${item.title}" has no price agreed yet.`)
    quantities.set(item.id, (quantities.get(item.id) ?? 0) + quantity)
  }
  if (!quantities.size) throw invalid("Send at least one line.")

  const byMaker = new Map<string, MakerItemRow[]>()
  for (const id of quantities.keys()) {
    const item = mine.get(id)!
    byMaker.set(item.maker_partner_id, [...(byMaker.get(item.maker_partner_id) ?? []), item])
  }
  return Array.from(byMaker.entries()).map(([maker_partner_id, makerItems]) => {
    const priced = makerItems.map((item) => {
      const quantity = quantities.get(item.id)!
      const unit_price = round2(num(item.unit_price))
      return { item_id: item.id, title: item.title, quantity, unit_price, amount: round2(unit_price * quantity) }
    })
    const maker_pay = round2(priced.reduce((s, l) => s + l.amount, 0))
    const courier_estimate = courierEstimate(makerItems, env)
    return {
      maker_partner_id,
      lines: priced,
      maker_pay,
      courier_estimate,
      need: round2(maker_pay + courier_estimate),
      from_location_id: makerItems.find((i) => i.from_location_id)?.from_location_id ?? null,
      weight_grams: makerItems.every((i) => Number(i.weight_grams) > 0)
        ? makerItems.reduce((s, i) => s + Number(i.weight_grams) * quantities.get(i.id)!, 0)
        : null,
      // One parcel, one answer: if any of its items is on "JYT pays", the whole parcel is.
      paid_by: makerItems.some((i) => i.paid_by === "jyt") ? ("jyt" as const) : ("partner" as const),
    }
  })
}

export const paymentSourceRef = (txnid: string) => `link_payment:${txnid}`

/**
 * Move the maker's share of a buyer payment JYT holds onto the deposit.
 * Caller holds the partner's lock. Never throws for a payment that cannot
 * fund: the order waits for a deposit instead.
 */
async function fundFromPayment(
  deps: MakerOrderDeps,
  partnerId: string,
  txnid: string,
  wanted: number,
  label: string
): Promise<PaymentFunding> {
  const none = (reason: string, held_by_jyt = false): PaymentFunding => ({ txnid, funded: 0, reason, held_by_jyt })
  const payment = deps.payment ? await deps.payment(partnerId, txnid) : null
  if (!payment || payment.partner_id !== partnerId) return none("JYT has no payment with that reference for this store.")
  if (payment.status !== "captured") return none("That payment is not confirmed yet.")
  if (payment.merchant !== "jyt") return none("That payment went to the store's own PayU account, not to JYT.")
  // A top-up is already on the deposit in full; it is not a buyer's payment.
  if (payment.metadata?.purpose === DEPOSIT_TOPUP_PURPOSE) return none("That payment is a balance top-up, not a buyer's payment.")
  if (String(payment.currency_code || "inr").toLowerCase() !== "inr") return none("That payment is not in rupees.")

  const source_ref = paymentSourceRef(txnid)
  const already = round2(
    (await deps.entries.list({ partner_id: partnerId, source_ref })).reduce((s, e) => s + num(e.amount), 0)
  )
  const paid = num(payment.verified_amount) > 0 ? num(payment.verified_amount) : num(payment.amount)
  const amount = round2(Math.min(wanted, paid) - already)
  if (!(amount > 0)) {
    return none(already > 0 ? "This payment has already been used." : "That payment has no amount.", true)
  }
  await deps.entries.create({
    partner_id: partnerId,
    kind: "deposit",
    amount,
    currency_code: "inr",
    source_ref,
    reason: `Maker's share of buyer payment ${txnid} for order ${label}`,
  })
  return {
    txnid,
    funded: amount,
    reason: paid < wanted ? "The payment is smaller than the maker's share." : null,
    held_by_jyt: true,
  }
}

/** PURE — is this address in India? An empty country is India (every order so far). */
export const isDomesticAddress = (to: Pick<MakerOrderAddress, "country"> | null | undefined) => {
  const c = String(to?.country ?? "").trim().toLowerCase()
  return !c || c === "in" || c === "ind" || c === "india"
}

export const INTERNATIONAL_NOT_OPEN =
  "Maker shipping outside India is not open yet. Ship this order yourself."
export const COD_ONE_PARCEL =
  "A cash-on-delivery order can only be sent when one maker ships all of it. Ship this order yourself."

const sameContent = (row: MakerOrderRow, group: MakerGroup, to: MakerOrderAddress, cod: number) =>
  round2(num(row.cod_amount)) === cod &&
  JSON.stringify(
    (row.lines || []).map((l) => [l.item_id, l.quantity, l.unit_price]).sort()
  ) === JSON.stringify(group.lines.map((l) => [l.item_id, l.quantity, l.unit_price]).sort()) &&
  JSON.stringify(Object.entries(row.ship_to || {}).sort()) === JSON.stringify(Object.entries(to || {}).sort())

/** What the instance is shown about one stand-in order. Nothing about the maker beyond their id. */
export function makerOrderView(row: MakerOrderRow) {
  const jytPays = row.maker_paid_by === "jyt"
  const need = needOf(row)
  return {
    id: row.id,
    reference_id: row.reference_id,
    display_ref: row.display_ref ?? null,
    maker_partner_id: row.maker_partner_id,
    status: row.status,
    /** `partner`: you pay the maker directly and they ship once paid. `jyt`: JYT pays from your deposit. */
    maker_paid_by: jytPays ? ("jyt" as const) : ("partner" as const),
    maker_paid_confirmed_at: row.maker_paid_confirmed_at ?? null,
    /** Cash the courier collects from the buyer, or null for a paid order. */
    cod_amount: num(row.cod_amount) > 0 ? round2(num(row.cod_amount)) : null,
    cod_paid_on_at: row.cod_paid_on_at ? new Date(row.cod_paid_on_at as any).toISOString() : null,
    /** `stock`: the seller bought these pieces for themselves. */
    purpose: row.purpose === "stock" ? ("stock" as const) : ("buyer_order" as const),
    /** Stock orders: null until the delivered pieces were taken in; then whether they were added to the product's stock, and if not, why. */
    stock_received_at: row.stock_received_at ?? null,
    stock_added: row.stock_added ?? null,
    stock_note: row.stock_note ?? null,
    lines: row.lines,
    maker_pay: round2(num(row.maker_pay)),
    courier_estimate: round2(num(row.courier_estimate)),
    /** One of the month's included parcels: the courier cost is on JYT. */
    courier_included: !!row.courier_included,
    weight_grams: row.weight_grams ?? null,
    /** What the deposit has to cover before the maker is asked: the courier only when the seller pays the maker directly. */
    needs: need,
    held_amount: round2(num(row.held_amount)),
    charged_amount: row.charged_amount == null ? null : round2(num(row.charged_amount)),
    carrier: row.carrier ?? null,
    awb: row.awb ?? null,
    tracking_url: row.tracking_url ?? null,
    released_at: row.released_at ?? null,
    accepted_at: row.accepted_at ?? null,
    shipped_at: row.shipped_at ?? null,
    delivered_at: row.delivered_at ?? null,
    canceled_at: row.canceled_at ?? null,
    /** The maker said no (the order is `canceled`): ship it yourself or choose another maker. */
    declined_at: row.declined_at ?? null,
    decline_reason: row.decline_reason ?? null,
    /** The parcel came back: `rto` (could not be delivered) or `buyer_return`. */
    returned_at: row.returned_at ?? null,
    return_kind: row.return_kind ?? null,
    return_reason: row.return_reason ?? null,
    return_settled_at: row.return_settled_at ?? null,
    return_charge: row.return_charge == null ? null : round2(num(row.return_charge)),
    maker_pay_refunded: !!row.maker_pay_refunded,
  }
}

/**
 * The instance sends (or re-sends, or edits) the maker's part of an order.
 *
 * Everything is checked before anything is written, so a refused edit leaves
 * every row as it was. Lines can change while the maker has not accepted;
 * after that the instance has to cancel and JYT staff step in.
 */
export async function placeMakerOrder(deps: MakerOrderDeps, caller: LinkCaller, input: PlaceMakerOrderInput) {
  const itemIds = Array.from(new Set((input.lines || []).map((l) => l.item_id)))
  const items = itemIds.length ? await deps.items.list({ partner_id: caller.partner_id, id: itemIds }) : []
  const groups = priceMakerLines(caller.partner_id, items, input.lines, deps.env)
  // International is work in progress (customs papers, duties, other carriers): refused, in words the seller reads.
  if (!isDomesticAddress(input.to)) throw notAllowed(INTERNATIONAL_NOT_OPEN)
  const cod = round2(Math.max(0, num(input.cod_amount)))
  // Two parcels must never each collect the buyer's cash.
  if (cod > 0 && groups.length !== 1) throw notAllowed(COD_ONE_PARCEL)
  if (cod > 0 && input.payment_txnid) throw notAllowed("An order paid online cannot also collect cash on delivery.")
  const purpose = input.purpose === "stock" ? ("stock" as const) : ("buyer_order" as const)
  // Stock is the seller's own purchase: there is no buyer to collect from or to have paid.
  if (purpose === "stock" && (cod > 0 || input.payment_txnid)) {
    throw notAllowed("A stock order has no buyer: it cannot collect cash or use a buyer's payment.")
  }

  return deps.lock(lockKey(caller.partner_id), async () => {
    const existing = await deps.orders.list({ partner_id: caller.partner_id, reference_id: input.reference_id })
    const byMaker = new Map(existing.map((r) => [r.maker_partner_id, r]))

    // ── check everything first ──
    for (const group of groups) {
      const row = byMaker.get(group.maker_partner_id)
      if (!row) continue
      if (row.status === "canceled") throw notAllowed("This order was cancelled and cannot be sent again.")
      if (!sameContent(row, group, input.to, cod) && !EDITABLE.includes(row.status)) {
        throw notAllowed("The maker has already accepted this order, so it can no longer be changed.")
      }
    }
    const wanted = new Set(groups.map((g) => g.maker_partner_id))
    const dropped = existing.filter((r) => !wanted.has(r.maker_partner_id) && r.status !== "canceled")
    for (const row of dropped) {
      if (!EDITABLE.includes(row.status)) {
        throw notAllowed("The maker has already accepted part of this order, so those lines can no longer be removed.")
      }
    }

    // ── then write ──
    const at = now(deps)
    for (const row of dropped) {
      await deps.orders.update(row.id, { status: "canceled", held_amount: 0, canceled_at: at })
    }
    // The buyer already paid JYT: set the maker's share aside from that payment.
    const payment = input.payment_txnid
      ? await fundFromPayment(
          deps,
          caller.partner_id,
          input.payment_txnid,
          // All of it: when JYT holds the buyer's money, JYT pays every maker on the order.
          round2(groups.reduce((s, g) => s + g.need, 0)),
          input.display_ref || input.reference_id
        )
      : null
    const position = await loadPosition(deps, caller.partner_id)
    let { available } = position

    // Included parcels already taken this month (other orders only: this
    // order's own rows are decided again below).
    const month = monthKeyIST(at)
    let includedUsed = (await deps.orders.list({ partner_id: caller.partner_id })).filter(
      (o) =>
        o.courier_included &&
        o.status !== "canceled" &&
        o.reference_id !== input.reference_id &&
        monthKeyIST(o.created_at ?? at) === month
    ).length

    const out: MakerOrderRow[] = []
    for (const group of groups) {
      const row = byMaker.get(group.maker_partner_id)
      if (row && !EDITABLE.includes(row.status)) {
        // Unchanged and already with the maker: a repeat send.
        out.push(row)
        continue
      }
      // JYT pays when the agreement says so, when JYT holds the buyer's money,
      // or when this order was already set up that way (money may sit on the
      // deposit for it: a later re-send must not turn it back).
      const jytPays = group.paid_by === "jyt" || !!payment?.held_by_jyt || row?.maker_paid_by === "jyt"
      const included = isLightParcel(group.weight_grams) && includedUsed < SHIPMENTS_INCLUDED_PER_MONTH
      if (included) includedUsed++
      // The seller pays the maker directly: only the courier is JYT's to
      // collect, and not even that for an included parcel.
      const need = round2((jytPays ? group.maker_pay : 0) + (included ? 0 : group.courier_estimate))
      // What this row already holds is its own to reuse.
      const free = round2(available + (row && HOLDING.includes(row.status) ? num(row.held_amount) : 0))
      const funded = coversNeed(position, need, free)
      const patch = {
        maker_paid_by: (jytPays ? "jyt" : "partner") as "jyt" | "partner",
        display_ref: input.display_ref ?? row?.display_ref ?? null,
        ship_to: input.to,
        lines: group.lines,
        maker_pay: group.maker_pay,
        courier_estimate: group.courier_estimate,
        weight_grams: group.weight_grams,
        courier_included: included,
        from_location_id: group.from_location_id,
        cod_amount: cod > 0 ? cod : null,
        status: (funded ? "released" : "awaiting_funds") as MakerOrderStatus,
        held_amount: funded ? need : 0,
        released_at: funded ? row?.released_at ?? at : null,
      }
      available = round2(free - (funded ? need : 0))
      out.push(
        row
          ? await deps.orders.update(row.id, patch)
          : await deps.orders.create({
              partner_id: caller.partner_id,
              instance_audience: caller.audience,
              reference_id: input.reference_id,
              maker_partner_id: group.maker_partner_id,
              purpose,
              ...patch,
            })
      )
    }
    return { orders: out.map(makerOrderView), deposit: await loadPosition(deps, caller.partner_id), payment }
  })
}

export const STOCK_REFERENCE_PREFIX = "stock_"

/**
 * What a stock order of `quantity` pieces would cost, from the same rules the
 * order itself is priced by. Writes nothing and holds nothing, so the figures
 * can still move if another order takes the balance or the last included
 * parcel first; the order decides again when it is placed.
 */
export async function previewStockOrder(
  deps: MakerOrderDeps,
  partnerId: string,
  line: { item_id: string; quantity: number }
) {
  const items = await deps.items.list({ partner_id: partnerId, id: [line.item_id] })
  const [group] = priceMakerLines(partnerId, items, [line], deps.env)
  const [position, orders] = await Promise.all([loadPosition(deps, partnerId), deps.orders.list({ partner_id: partnerId })])
  const month = monthKeyIST(now(deps))
  const used = orders.filter(
    (o) => o.courier_included && o.status !== "canceled" && monthKeyIST(o.created_at ?? now(deps)) === month
  ).length
  const included = isLightParcel(group.weight_grams) && used < SHIPMENTS_INCLUDED_PER_MONTH
  const needs = round2((group.paid_by === "jyt" ? group.maker_pay : 0) + (included ? 0 : group.courier_estimate))
  return {
    currency_code: "inr" as const,
    quantity: group.lines[0].quantity,
    unit_price: group.lines[0].unit_price,
    maker_pay: group.maker_pay,
    maker_paid_by: group.paid_by,
    courier_estimate: included ? 0 : group.courier_estimate,
    courier_included: included,
    /** Set aside from the balance with JYT when the order is placed. */
    needs,
    available: position.available,
    covered: coversNeed(position, needs, position.available),
  }
}

/** This seller's stock orders (pieces bought from a maker for themselves), newest first. */
export async function listStockOrders(deps: MakerOrderDeps, partnerId: string) {
  const rows = (await deps.orders.list({ partner_id: partnerId, purpose: "stock" })).sort(
    (a, b) => new Date((b.created_at as any) ?? 0).getTime() - new Date((a.created_at as any) ?? 0).getTime()
  )
  return rows.map(makerOrderView)
}

/** One stock order of this seller, by its JYT id. "Not found" for a buyer's order or anyone else's. */
export async function stockOrderOf(deps: MakerOrderDeps, partnerId: string, id: string) {
  const [row] = await deps.orders.list({ id, partner_id: partnerId, purpose: "stock" })
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "No stock order with that id")
  return row
}

/** This partner's stand-in orders for one of its own order refs. "Not found" for anyone else's. */
export async function makerOrderStatus(deps: MakerOrderDeps, caller: LinkCaller, referenceId: string) {
  const rows = await deps.orders.list({ partner_id: caller.partner_id, reference_id: referenceId })
  if (!rows.length) throw new MedusaError(MedusaError.Types.NOT_FOUND, "No maker order with that reference")
  return { orders: rows.map(makerOrderView), deposit: await loadPosition(deps, caller.partner_id) }
}

/**
 * The instance withdraws an order (the buyer cancelled). Possible until a
 * label exists; a parcel already booked or sent is answered `canceled: false`
 * with the reason, and stays as it is.
 */
export async function cancelMakerOrder(deps: MakerOrderDeps, caller: LinkCaller, referenceId: string) {
  return deps.lock(lockKey(caller.partner_id), async () => {
    const rows = await deps.orders.list({ partner_id: caller.partner_id, reference_id: referenceId })
    if (!rows.length) throw new MedusaError(MedusaError.Types.NOT_FOUND, "No maker order with that reference")
    const at = now(deps)
    const results: Array<ReturnType<typeof makerOrderView> & { canceled: boolean; reason: string | null }> = []
    for (const row of rows) {
      if (row.status === "canceled") {
        results.push({ ...makerOrderView(row), canceled: true, reason: null })
      } else if (!CANCELABLE.includes(row.status)) {
        results.push({
          ...makerOrderView(row),
          canceled: false,
          reason: "The maker has already booked or sent this parcel. Ask JYT to stop it.",
        })
      } else {
        const updated = await deps.orders.update(row.id, { status: "canceled", held_amount: 0, canceled_at: at })
        results.push({ ...makerOrderView(updated), canceled: true, reason: null })
      }
    }
    // The money a cancelled order held may be what a waiting one needs.
    await releaseWithinLock(deps, caller.partner_id)
    return { orders: results, deposit: await loadPosition(deps, caller.partner_id) }
  })
}

/** The partner's active agreements: what the instance can mark its own products with. */
export async function listMakerItems(deps: MakerOrderDeps, caller: LinkCaller) {
  const rows = await deps.items.list({ partner_id: caller.partner_id })
  return {
    items: rows
      .filter((i) => i.partner_id === caller.partner_id)
      .map((i) => ({
        id: i.id,
        title: i.title,
        maker_partner_id: i.maker_partner_id,
        unit_price: round2(num(i.unit_price)),
        currency_code: "inr" as const,
        paid_by: i.paid_by === "jyt" ? ("jyt" as const) : ("partner" as const),
        status: i.status,
      })),
  }
}

export async function linkDeposit(deps: MakerOrderDeps, caller: LinkCaller) {
  return { deposit: await loadPosition(deps, caller.partner_id) }
}

/** Oldest first, release every waiting order the deposit now covers. Caller holds the partner's lock. */
async function releaseWithinLock(deps: MakerOrderDeps, partnerId: string): Promise<MakerOrderRow[]> {
  const waiting = (await deps.orders.list({ partner_id: partnerId, status: "awaiting_funds" })).sort(
    (a, b) => new Date(a.created_at ?? 0).getTime() - new Date(b.created_at ?? 0).getTime()
  )
  if (!waiting.length) return []
  const position = await loadPosition(deps, partnerId)
  let { available } = position
  const released: MakerOrderRow[] = []
  const at = now(deps)
  for (const row of waiting) {
    const need = needOf(row)
    if (!coversNeed(position, need, available)) continue
    released.push(await deps.orders.update(row.id, { status: "released", held_amount: need, released_at: at }))
    available = round2(available - need)
  }
  return released
}

/** After money comes in (or a limit is raised): let the waiting orders through. */
export async function releaseAwaitingMakerOrders(deps: MakerOrderDeps, partnerId: string) {
  return deps.lock(lockKey(partnerId), () => releaseWithinLock(deps, partnerId))
}

/**
 * JYT staff record money on a partner's deposit (a bank transfer received, a
 * correction). A positive amount adds. Waiting orders are released at once.
 */
export async function recordDepositEntry(
  deps: MakerOrderDeps,
  partnerId: string,
  input: { kind: "deposit" | "refund" | "adjustment"; amount: number; reason: string; created_by?: string | null }
) {
  const amount = round2(num(input.amount))
  if (!amount) throw invalid("Enter an amount.")
  if (input.kind === "deposit" && amount < 0) throw invalid("A deposit adds money. Use an adjustment to take it back.")
  if (!String(input.reason || "").trim()) throw invalid("Say what this money is for.")
  return deps.lock(lockKey(partnerId), async () => {
    const entry = await deps.entries.create({
      partner_id: partnerId,
      kind: input.kind,
      amount,
      currency_code: "inr",
      reason: String(input.reason).trim(),
      created_by: input.created_by ?? null,
    })
    const released = await releaseWithinLock(deps, partnerId)
    return { entry, released: released.map(makerOrderView), deposit: await loadPosition(deps, partnerId) }
  })
}

/**
 * The parcel has left the maker: take what JYT is owed from the partner's
 * deposit, once. Maker pay + courier when JYT pays the maker; the courier
 * alone when the seller paid the maker directly. `courierCost` is the real label cost when known,
 * else the estimate that was held. A second call finds the charge and changes
 * nothing.
 */
export async function chargeShippedMakerOrder(
  deps: MakerOrderDeps,
  order: Pick<MakerOrderRow, "id" | "partner_id">,
  opts: {
    courierCost?: number | null
    /** The parcel's real weight, as recorded when the label was booked. Decides whether it is an included one. */
    weightGrams?: number | null
    /**
     * `label`: charged the moment the maker books the label (JYT's courier
     * account is spent then); the order reads "label booked" until the carrier
     * picks it up. `ship` (default): charged as the parcel leaves.
     */
    at?: "label" | "ship"
  } = {}
) {
  return deps.lock(lockKey(order.partner_id), async () => {
    const [row] = await deps.orders.list({ id: order.id, partner_id: order.partner_id })
    if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Maker order not found")
    // A cancelled label gives its charge back, so "already charged" is what is
    // still taken net of that, not "a charge once existed".
    const taken = await netLabelCharge(deps, row)
    if (taken > 0 || row.charged_amount != null || ["shipped", "delivered", "returned"].includes(row.status)) {
      return { order: row, charged: false as const }
    }
    const after =
      opts.at === "label"
        ? { status: "label_booked" as const }
        : { status: "shipped" as const, shipped_at: row.shipped_at ?? now(deps) }
    if (!HOLDING.includes(row.status)) {
      throw notAllowed(`A maker order that is ${row.status.replace("_", " ")} cannot be charged.`)
    }
    // The real weight, once known, decides inclusion for good.
    const realWeight = Number(opts.weightGrams) > 0 ? Math.round(Number(opts.weightGrams)) : null
    const included = await includedAtRealWeight(deps, row, realWeight)
    const weighed = realWeight != null ? { weight_grams: realWeight, courier_included: included } : {}
    const courier = included
      ? 0
      : opts.courierCost != null && num(opts.courierCost) >= 0
        ? num(opts.courierCost)
        : num(row.courier_estimate)
    // The seller paid the maker directly: only the courier is taken.
    const makerPay = row.maker_paid_by === "jyt" ? num(row.maker_pay) : 0
    const total = round2(makerPay + courier)
    if (!(total > 0)) {
      // Seller paid the maker, and the parcel is an included one: nothing is owed.
      const free = await deps.orders.update(row.id, { ...weighed, ...after, held_amount: 0, charged_amount: 0 })
      return { order: free, charged: false as const }
    }
    await deps.entries.create({
      partner_id: row.partner_id,
      kind: "charge",
      amount: -total,
      currency_code: "inr",
      maker_order_id: row.id,
      reason:
        row.maker_paid_by === "jyt"
          ? `Maker order ${row.display_ref || row.reference_id}: maker ${round2(makerPay)} + courier ${round2(courier)}`
          : `Maker order ${row.display_ref || row.reference_id}: courier ${round2(courier)} (maker paid by the seller)`,
    })
    const updated = await deps.orders.update(row.id, { ...weighed, ...after, held_amount: 0, charged_amount: total })
    return { order: updated, charged: true as const }
  })
}

/** Entries a return wrote carry this, so they are never mistaken for the label's own charge. */
export const returnSourceRef = (orderId: string) => `maker_return:${orderId}`

/** What is still taken from the deposit for this order's label: charges less the refunds of cancelled labels. */
async function netLabelCharge(deps: MakerOrderDeps, row: Pick<MakerOrderRow, "id" | "partner_id">) {
  const entries = await deps.entries.list({ partner_id: row.partner_id, maker_order_id: row.id })
  return round2(-entries.filter((e) => !e.source_ref).reduce((s, e) => s + num(e.amount), 0))
}

/** Is this parcel one of the month's included ones, now its real weight is known? Unknown weight changes nothing. */
async function includedAtRealWeight(deps: MakerOrderDeps, row: MakerOrderRow, realWeight: number | null) {
  let included = !!row.courier_included
  if (realWeight == null) return included
  if (!isLightParcel(realWeight)) return false
  if (included) return true
  const month = monthKeyIST(row.created_at ?? now(deps))
  const used = (await deps.orders.list({ partner_id: row.partner_id })).filter(
    (o) => o.id !== row.id && o.courier_included && o.status !== "canceled" && monthKeyIST(o.created_at ?? now(deps)) === month
  ).length
  return used < SHIPMENTS_INCLUDED_PER_MONTH
}

// ─── The maker's side ───────────────────────────────────────────────────────

/** What a maker is ever shown: orders the seller's money already covers, onward. Never a waiting or cancelled one. */
const MAKER_VISIBLE: MakerOrderStatus[] = ["released", "accepted", "label_booked", "shipped", "delivered", "returned"]

/** This maker's orders from instance sellers, newest first; with `id`, that one (empty when it is not theirs). */
export async function makerSideOrders(deps: MakerOrderDeps, makerPartnerId: string, opts: { id?: string } = {}) {
  const rows = await deps.orders.list({ maker_partner_id: makerPartnerId, ...(opts.id ? { id: opts.id } : {}) })
  return rows
    .filter((r) => r.maker_partner_id === makerPartnerId && MAKER_VISIBLE.includes(r.status))
    .sort((a, b) => new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime())
}

const makerOrderNotFound = () => new MedusaError(MedusaError.Types.NOT_FOUND, "Shipment not found")

/** The maker says they will pack it. From then on the seller can no longer edit the lines. A repeat changes nothing. */
export async function acceptMakerOrder(
  deps: MakerOrderDeps,
  makerPartnerId: string,
  orderId: string,
  opts: { by?: string | null } = {}
) {
  const [seen] = await makerSideOrders(deps, makerPartnerId, { id: orderId })
  if (!seen) throw makerOrderNotFound()
  // Under the seller's lock: an accept must not cross a cancel.
  return deps.lock(lockKey(seen.partner_id), async () => {
    const [row] = await deps.orders.list({ id: orderId, maker_partner_id: makerPartnerId })
    if (!row || !MAKER_VISIBLE.includes(row.status)) throw makerOrderNotFound()
    if (row.status !== "released") return row
    return deps.orders.update(row.id, {
      status: "accepted",
      accepted_at: now(deps),
      ...(opts.by ? { metadata: staffNote(deps, row, "accept", opts.by) } : {}),
    })
  })
}

/**
 * When JYT staff act for a maker who has not answered, it is written on the
 * order who did what. A record for people to read; nothing is decided from it.
 */
function staffNote(deps: MakerOrderDeps, row: MakerOrderRow, action: string, by: string, note?: string | null) {
  const meta = row.metadata || {}
  return {
    ...meta,
    staff_actions: [...(meta.staff_actions || []), { action, by, note: note ? String(note).trim() : null, at: now(deps) }],
  }
}

/** One order, for staff acting on it: it must be this seller's. */
export async function staffMakerOrder(deps: MakerOrderDeps, sellerPartnerId: string, orderId: string) {
  const [row] = await deps.orders.list({ id: orderId, partner_id: sellerPartnerId })
  if (!row || row.partner_id !== sellerPartnerId) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Maker order not found")
  return row
}

/**
 * The maker says no (out of stock, cannot make it in time), or JYT staff say
 * it for a maker who never answered. Possible until a label is booked: after
 * that the label is cancelled first. The money it held is free again, and the
 * seller sees the order declined with the reason, to ship it themselves.
 */
export async function declineMakerOrder(
  deps: MakerOrderDeps,
  order: Pick<MakerOrderRow, "id" | "partner_id">,
  opts: { makerPartnerId?: string; reason: string; by?: string | null }
) {
  const reason = String(opts.reason || "").trim()
  if (!reason) throw invalid("Say why this order is declined. The seller reads it.")
  return deps.lock(lockKey(order.partner_id), async () => {
    const [row] = await deps.orders.list({ id: order.id, partner_id: order.partner_id })
    if (!row || (opts.makerPartnerId && row.maker_partner_id !== opts.makerPartnerId)) throw makerOrderNotFound()
    if (row.status === "canceled") {
      if (row.declined_at) return { order: row, declined: false as const, released: [] as MakerOrderRow[] }
      throw makerOrderNotFound()
    }
    if (row.status !== "released" && row.status !== "accepted") {
      if (opts.makerPartnerId && !MAKER_VISIBLE.includes(row.status)) throw makerOrderNotFound()
      throw notAllowed("A label is already booked for this order. Cancel the label first.")
    }
    const at = now(deps)
    const updated = await deps.orders.update(row.id, {
      status: "canceled",
      held_amount: 0,
      canceled_at: at,
      declined_at: at,
      decline_reason: reason.slice(0, 500),
      ...(opts.by ? { metadata: staffNote(deps, row, "decline", opts.by, reason) } : {}),
    })
    // What it held may be what a waiting order needs.
    const released = await releaseWithinLock(deps, row.partner_id)
    return { order: updated, declined: true as const, released }
  })
}

/**
 * Take a booked label off the order, in the books: the charge goes back to the
 * seller's deposit and is set aside again, and the order is "accepted" once
 * more, ready for a new label. Only before the courier has picked the parcel
 * up. The caller cancels the booking with the carrier (workflow
 * `cancelMakerOrderLabelWorkflow`); this returns what to cancel.
 */
export async function releaseMakerLabel(
  deps: MakerOrderDeps,
  order: Pick<MakerOrderRow, "id" | "partner_id">,
  opts: { makerPartnerId?: string; by?: string | null; reason?: string | null } = {}
) {
  return deps.lock(lockKey(order.partner_id), async () => {
    const [row] = await deps.orders.list({ id: order.id, partner_id: order.partner_id })
    if (!row || (opts.makerPartnerId && row.maker_partner_id !== opts.makerPartnerId) || !MAKER_VISIBLE.includes(row.status)) {
      throw makerOrderNotFound()
    }
    if (row.status !== "label_booked" || !row.awb) {
      throw notAllowed(
        row.status === "released" || row.status === "accepted"
          ? "No label is booked for this order."
          : "The courier already has this parcel. A label can only be cancelled before pickup."
      )
    }
    const at = now(deps)
    const taken = await netLabelCharge(deps, row)
    if (taken > 0) {
      await deps.entries.create({
        partner_id: row.partner_id,
        kind: "refund",
        amount: taken,
        currency_code: "inr",
        maker_order_id: row.id,
        reason: `Maker order ${row.display_ref || row.reference_id}: label ${row.awb} cancelled`,
        created_by: opts.by ?? null,
      })
    }
    const label = {
      carrier: String(row.carrier || ""),
      awb: row.awb,
      provider_refs: row.metadata?.label?.provider_refs ?? null,
    }
    const meta: Record<string, any> = opts.by
      ? staffNote(deps, row, "cancel_label", opts.by, opts.reason)
      : { ...(row.metadata || {}) }
    const updated = await deps.orders.update(row.id, {
      status: "accepted",
      // Set aside again: a new label for the same parcel must still be covered.
      held_amount: taken,
      charged_amount: null,
      carrier: null,
      awb: null,
      tracking_url: null,
      metadata: {
        ...meta,
        label: null,
        canceled_labels: [...(meta.canceled_labels || []), { ...label, canceled_at: at, refunded: taken }],
      },
    })
    return { order: updated, label, refunded: taken }
  })
}

/**
 * The parcel is coming back. `rto`: the courier's own word (the tracking job)
 * or staff. `buyer_return`: the seller's server says the buyer returned it.
 * Nothing is charged here: staff settle what it costs (`settleMakerOrderReturn`),
 * and until then the maker is not paid out for it. A repeat changes nothing.
 */
export async function recordMakerOrderReturn(
  deps: MakerOrderDeps,
  order: Pick<MakerOrderRow, "id" | "partner_id">,
  opts: { kind: "rto" | "buyer_return"; reason?: string | null; by?: string | null }
) {
  return deps.lock(lockKey(order.partner_id), async () => {
    const [row] = await deps.orders.list({ id: order.id, partner_id: order.partner_id })
    if (!row) throw makerOrderNotFound()
    if (row.status === "returned") return { order: row, recorded: false as const }
    const allowed: MakerOrderStatus[] = opts.kind === "rto" ? ["label_booked", "shipped"] : ["shipped", "delivered"]
    if (!allowed.includes(row.status) || !row.awb) {
      throw notAllowed(
        opts.kind === "rto"
          ? "Only a parcel on its way can come back undelivered."
          : "Only a parcel that was sent can be returned by the buyer."
      )
    }
    const reason = opts.reason ? String(opts.reason).trim().slice(0, 500) : null
    const updated = await deps.orders.update(row.id, {
      status: "returned",
      returned_at: now(deps),
      return_kind: opts.kind,
      return_reason: reason,
      ...(opts.by ? { metadata: staffNote(deps, row, `return_${opts.kind}`, opts.by, reason) } : {}),
    })
    return { order: updated, recorded: true as const }
  })
}

/**
 * JYT staff close a return: what the return courier cost (taken from the
 * seller's deposit), and whether the maker keeps their pay. Giving the pay
 * back is only possible when JYT was the one paying the maker and has not
 * paid it out yet (`makerAlreadyPaid`); what a seller paid a maker directly
 * is between the two of them. Once, and it cannot be redone.
 */
export async function settleMakerOrderReturn(
  deps: MakerOrderDeps,
  order: Pick<MakerOrderRow, "id" | "partner_id">,
  opts: { returnCourier: number; refundMakerPay?: boolean; makerAlreadyPaid?: boolean; note?: string | null; by?: string | null }
) {
  const courier = round2(num(opts.returnCourier))
  if (courier < 0) throw invalid("The return courier cost cannot be below zero.")
  return deps.lock(lockKey(order.partner_id), async () => {
    const [row] = await deps.orders.list({ id: order.id, partner_id: order.partner_id })
    if (!row) throw makerOrderNotFound()
    if (row.status !== "returned") throw notAllowed("This order has not come back.")
    if (row.return_settled_at) throw notAllowed("This return is already settled.")
    const makerPay = round2(num(row.maker_pay))
    if (opts.refundMakerPay) {
      if (row.maker_paid_by !== "jyt") {
        throw notAllowed("The seller paid this maker directly. That money is between the two of them.")
      }
      if (opts.makerAlreadyPaid) {
        throw notAllowed("JYT has already paid the maker for this order. Take it back from the maker first.")
      }
    }
    const ref = row.display_ref || row.reference_id
    const source_ref = returnSourceRef(row.id)
    if (courier > 0) {
      await deps.entries.create({
        partner_id: row.partner_id,
        kind: "charge",
        amount: -courier,
        currency_code: "inr",
        maker_order_id: row.id,
        source_ref,
        reason: `Maker order ${ref}: return courier${opts.note ? ` (${String(opts.note).trim()})` : ""}`,
        created_by: opts.by ?? null,
      })
    }
    if (opts.refundMakerPay && makerPay > 0) {
      await deps.entries.create({
        partner_id: row.partner_id,
        kind: "refund",
        amount: makerPay,
        currency_code: "inr",
        maker_order_id: row.id,
        source_ref,
        reason: `Maker order ${ref}: returned, maker's pay given back`,
        created_by: opts.by ?? null,
      })
    }
    const updated = await deps.orders.update(row.id, {
      return_settled_at: now(deps),
      return_charge: courier,
      maker_pay_refunded: !!opts.refundMakerPay,
      ...(opts.by ? { metadata: staffNote(deps, row, "settle_return", opts.by, opts.note) } : {}),
    })
    // Money given back may let a waiting order through.
    const released = await releaseWithinLock(deps, row.partner_id)
    return { order: updated, released, deposit: await loadPosition(deps, row.partner_id) }
  })
}

/**
 * The courier billed a different amount than the label was charged at (it
 * re-weighed the parcel, or gave some back). Staff enter the difference:
 * above zero is taken from the seller's balance, below zero is given back.
 * Only for a parcel that has a label; never below what was charged in all.
 */
export async function adjustMakerOrderCourier(
  deps: MakerOrderDeps,
  order: Pick<MakerOrderRow, "id" | "partner_id">,
  opts: { amount: number; note: string; by?: string | null }
) {
  const amount = round2(num(opts.amount))
  const note = String(opts.note || "").trim()
  if (!amount) throw invalid("Enter the difference in rupees: above zero to charge more, below zero to give back.")
  if (note.length < 3) throw invalid("Say why, e.g. what the courier re-weighed the parcel to.")
  return deps.lock(lockKey(order.partner_id), async () => {
    const [row] = await deps.orders.list({ id: order.id, partner_id: order.partner_id })
    if (!row) throw makerOrderNotFound()
    if (!["label_booked", "shipped", "delivered", "returned"].includes(row.status) || !row.awb) {
      throw notAllowed("Only a parcel with a label has a courier charge to correct.")
    }
    const charged = round2(num(row.charged_amount))
    if (charged + amount < 0) {
      throw notAllowed(`Only ${charged} was charged for this parcel's courier: no more than that can be given back.`)
    }
    const ref = row.display_ref || row.reference_id
    await deps.entries.create({
      partner_id: row.partner_id,
      kind: amount > 0 ? "charge" : "refund",
      amount: -amount,
      currency_code: "inr",
      maker_order_id: row.id,
      reason: `Maker order ${ref}: courier charge corrected (${note})`,
      created_by: opts.by ?? null,
    })
    const updated = await deps.orders.update(row.id, {
      charged_amount: round2(charged + amount),
      // A parcel the courier charged more for was not one of the included ones after all.
      ...(amount > 0 && row.courier_included ? { courier_included: false } : {}),
      ...(opts.by ? { metadata: staffNote(deps, row, "adjust_courier", opts.by, `${amount > 0 ? "+" : ""}${amount}: ${note}`) } : {}),
    })
    const released = amount < 0 ? await releaseWithinLock(deps, row.partner_id) : []
    return { order: updated, released, deposit: await loadPosition(deps, row.partner_id) }
  })
}

/**
 * PURE — is JYT's payment to the maker for this order on hold, and why.
 * `null`: pay as usual.
 */
export function makerPayHold(row: Pick<MakerOrderRow, "status" | "return_settled_at" | "maker_pay_refunded">): "return_open" | "pay_given_back" | null {
  if (row.maker_pay_refunded) return "pay_given_back"
  if (row.status === "returned" && !row.return_settled_at) return "return_open"
  return null
}

/**
 * Before a label is booked: with the parcel's REAL weight and the courier's
 * quote, make sure the seller's deposit covers it, and set that much aside.
 * No balance, no label: a parcel that turned out heavier than an included one,
 * or dearer than was held, is refused here, before any courier is called.
 */
export async function reserveMakerLabel(
  deps: MakerOrderDeps,
  order: Pick<MakerOrderRow, "id" | "partner_id">,
  opts: { makerPartnerId: string; weightGrams: number; courierQuote?: number | null }
) {
  return deps.lock(lockKey(order.partner_id), async () => {
    const [row] = await deps.orders.list({ id: order.id, partner_id: order.partner_id })
    if (!row || row.maker_partner_id !== opts.makerPartnerId || !MAKER_VISIBLE.includes(row.status)) {
      throw makerOrderNotFound()
    }
    if (row.status !== "released" && row.status !== "accepted") {
      throw notAllowed("A label is already booked for this order.")
    }
    const realWeight = Math.round(Number(opts.weightGrams))
    if (!(realWeight > 0)) throw invalid("Enter the packed parcel's weight in grams.")
    const included = await includedAtRealWeight(deps, row, realWeight)
    const quote = opts.courierQuote != null && num(opts.courierQuote) > 0 ? num(opts.courierQuote) : num(row.courier_estimate)
    const need = round2((row.maker_paid_by === "jyt" ? num(row.maker_pay) : 0) + (included ? 0 : quote))
    const held = num(row.held_amount)
    if (need > held) {
      const position = await loadPosition(deps, row.partner_id)
      if (!coversNeed(position, round2(need - held), position.available)) {
        throw notAllowed(
          "The seller's balance with JYT does not cover the courier for this parcel yet. A label can be booked once they add money."
        )
      }
    }
    const updated = await deps.orders.update(row.id, {
      weight_grams: realWeight,
      courier_included: included,
      held_amount: need,
    })
    return { order: updated, courier_included: included, set_aside: need }
  })
}

export type MakerLabel = {
  carrier: string
  awb: string | null
  tracking_url?: string | null
  label_url?: string | null
  provider_refs?: Record<string, any> | null
  /** What the courier costs JYT for this parcel, when known. */
  courier_cost?: number | null
  weight_grams?: number | null
}

/**
 * The courier took the booking: write the label on the order and charge the
 * seller's deposit. For an order the seller pays the maker for directly, this
 * is also the moment the maker confirms they were paid (founder, 26 Dec 2026:
 * a maker does not ship unpaid, so a booked label means paid in full).
 */
export async function recordMakerLabel(
  deps: MakerOrderDeps,
  order: Pick<MakerOrderRow, "id" | "partner_id">,
  label: MakerLabel,
  opts: { by?: string | null } = {}
) {
  const [row] = await deps.orders.list({ id: order.id, partner_id: order.partner_id })
  if (!row) throw makerOrderNotFound()
  const at = now(deps)
  await deps.orders.update(row.id, {
    carrier: label.carrier,
    awb: label.awb,
    tracking_url: label.tracking_url ?? null,
    accepted_at: row.accepted_at ?? at,
    maker_paid_confirmed_at: row.maker_paid_by === "jyt" ? row.maker_paid_confirmed_at ?? null : row.maker_paid_confirmed_at ?? at,
    metadata: {
      ...(opts.by ? staffNote(deps, row, "book_label", opts.by) : row.metadata || {}),
      label: {
        label_url: label.label_url ?? null,
        provider_refs: label.provider_refs ?? null,
        courier_cost: label.courier_cost ?? null,
        booked_at: at,
      },
    },
  })
  return chargeShippedMakerOrder(deps, order, {
    courierCost: label.courier_cost,
    weightGrams: label.weight_grams,
    at: "label",
  })
}

/** The carrier's word on a booked parcel. Forward only: delivered never goes back to shipped. */
export async function markMakerOrderProgress(
  deps: MakerOrderDeps,
  row: MakerOrderRow,
  state: "shipped" | "delivered" | "pending" | "rto"
) {
  if (state === "rto") {
    // The courier is bringing it back. Recorded once; staff settle what it costs.
    if (!row.awb || (row.status !== "label_booked" && row.status !== "shipped")) return row
    const { order } = await recordMakerOrderReturn(deps, row, { kind: "rto", reason: "The courier could not deliver it" })
    return order
  }
  if (state === "pending" || !row.awb) return row
  if (row.status !== "label_booked" && row.status !== "shipped") return row
  if (state === "shipped" && row.status === "shipped") return row
  const at = now(deps)
  return deps.orders.update(row.id, {
    status: state,
    shipped_at: row.shipped_at ?? at,
    ...(state === "delivered" ? { delivered_at: at } : {}),
  })
}

/**
 * A PayU top-up the partner made into JYT's account has been confirmed by PayU
 * itself: put it on the deposit, once, and let waiting orders through. Called
 * every time the payment is re-checked (webhook, and the instance's own
 * verify), so it must be safe to repeat. Anything that is not a confirmed
 * top-up into JYT's account returns null and writes nothing.
 */
export async function creditDepositTopup(deps: MakerOrderDeps, payment: LinkPaymentForFunding) {
  if (payment?.metadata?.purpose !== DEPOSIT_TOPUP_PURPOSE) return null
  if (payment.status !== "captured" || payment.merchant !== "jyt") return null
  const paid = num(payment.verified_amount) > 0 ? num(payment.verified_amount) : num(payment.amount)
  const source_ref = paymentSourceRef(payment.txnid)
  return deps.lock(lockKey(payment.partner_id), async () => {
    const already = round2(
      (await deps.entries.list({ partner_id: payment.partner_id, source_ref })).reduce((s, e) => s + num(e.amount), 0)
    )
    const amount = round2(paid - already)
    if (!(amount > 0)) return { credited: 0, released: [] as ReturnType<typeof makerOrderView>[] }
    await deps.entries.create({
      partner_id: payment.partner_id,
      kind: "deposit",
      amount,
      currency_code: "inr",
      source_ref,
      reason: `Balance top-up by PayU, ${payment.txnid}`,
    })
    const released = await releaseWithinLock(deps, payment.partner_id)
    return { credited: amount, released: released.map(makerOrderView) }
  })
}

/** JYT staff: the partner's deposit, its movements, and the orders waiting on it. */
export async function depositStatement(deps: MakerOrderDeps, partnerId: string) {
  const [entries, orders, creditLimit, house] = await Promise.all([
    deps.entries.list({ partner_id: partnerId }),
    deps.orders.list({ partner_id: partnerId }),
    deps.creditLimit(partnerId),
    deps.isHouse ? deps.isHouse(partnerId) : false,
  ])
  const month = monthKeyIST(now(deps))
  return {
    deposit: depositPosition(entries, orders, creditLimit, house),
    /** The courier cost of these is on JYT: light parcels, counted per calendar month in India. */
    included_parcels: {
      used: orders.filter(
        (o) => o.courier_included && o.status !== "canceled" && monthKeyIST(o.created_at ?? now(deps)) === month
      ).length,
      per_month: SHIPMENTS_INCLUDED_PER_MONTH,
      max_kg: INCLUDED_SHIPMENT_MAX_KG,
    },
    entries: entries
      .map((e) => ({
        id: e.id,
        kind: e.kind,
        amount: round2(num(e.amount)),
        reason: e.reason,
        maker_order_id: e.maker_order_id ?? null,
        source_ref: e.source_ref ?? null,
        created_by: e.created_by ?? null,
        created_at: (e as any).created_at ?? null,
      }))
      .reverse(),
    waiting: orders.filter((o) => o.status === "awaiting_funds").map(makerOrderView),
  }
}

/** JYT staff raise (or lower) how far below zero a partner's deposit may go; waiting orders are re-checked. */
export async function setCreditLimit(
  deps: MakerOrderDeps,
  partnerId: string,
  input: { credit_limit: number; note?: string | null; house?: boolean }
) {
  const limit = round2(num(input.credit_limit))
  if (limit < 0) throw invalid("A credit limit cannot be below zero.")
  if (!deps.saveCreditLimit) throw new Error("saveCreditLimit is not wired")
  if (input.house !== undefined && !deps.saveHouse) throw new Error("saveHouse is not wired")
  return deps.lock(lockKey(partnerId), async () => {
    await deps.saveCreditLimit!(partnerId, limit, input.note ? String(input.note).trim() : null)
    if (input.house !== undefined) await deps.saveHouse!(partnerId, !!input.house)
    const released = await releaseWithinLock(deps, partnerId)
    return { released: released.map(makerOrderView), deposit: await loadPosition(deps, partnerId) }
  })
}

// ─── Undo, for the workflows ────────────────────────────────────────────────

/**
 * Everything one operation wrote, in a form a workflow can keep as its
 * compensation input: plain JSON, enough to put the tables back.
 */
export type MakerOrderJournal = {
  created_orders: string[]
  created_entries: string[]
  /** Each changed order as it was BEFORE its first change in this operation. */
  orders_before: Array<{ id: string } & Record<string, any>>
  credit_limit_before: { partner_id: string; credit_limit: number } | null
  /** The house flag as it was before this operation changed it. */
  house_before?: { partner_id: string; house: boolean } | null
}

const RESTORED_ORDER_FIELDS = [
  "status",
  "maker_paid_by",
  "maker_paid_confirmed_at",
  "display_ref",
  "ship_to",
  "lines",
  "weight_grams",
  "courier_included",
  "from_location_id",
  "carrier",
  "awb",
  "tracking_url",
  "released_at",
  "accepted_at",
  "shipped_at",
  "delivered_at",
  "canceled_at",
  "declined_at",
  "decline_reason",
  "returned_at",
  "return_kind",
  "return_reason",
  "return_settled_at",
  "maker_pay_refunded",
  "metadata",
] as const
const RESTORED_MONEY_FIELDS = ["maker_pay", "courier_estimate", "held_amount"] as const

/**
 * The same deps, writing through to the real ones while noting every write.
 * The workflows (`src/workflows/jyt-link`) run every operation through this,
 * so a step that fails half-way, or is rolled back by a later step, leaves
 * the orders, the deposit ledger and the credit limit as they were.
 */
export function journaled(deps: MakerOrderDeps): { deps: MakerOrderDeps; journal: MakerOrderJournal } {
  const journal: MakerOrderJournal = {
    created_orders: [],
    created_entries: [],
    orders_before: [],
    credit_limit_before: null,
    house_before: null,
  }
  const seen = new Set<string>()
  const tracked: MakerOrderDeps = {
    ...deps,
    orders: {
      ...deps.orders,
      create: async (row) => {
        const made = await deps.orders.create(row)
        journal.created_orders.push(made.id)
        return made
      },
      update: async (id, patch) => {
        if (!seen.has(id) && !journal.created_orders.includes(id)) {
          seen.add(id)
          const [before] = await deps.orders.list({ id })
          if (before) {
            const snap: { id: string } & Record<string, any> = { id }
            for (const f of RESTORED_ORDER_FIELDS) snap[f] = (before as any)[f] ?? null
            for (const f of RESTORED_MONEY_FIELDS) snap[f] = num((before as any)[f])
            snap.charged_amount = before.charged_amount == null ? null : num(before.charged_amount)
            snap.return_charge = before.return_charge == null ? null : num(before.return_charge)
            snap.cod_amount = before.cod_amount == null ? null : num(before.cod_amount)
            journal.orders_before.push(snap)
          }
        }
        return deps.orders.update(id, patch)
      },
    },
    entries: {
      ...deps.entries,
      create: async (row) => {
        const made = await deps.entries.create(row)
        journal.created_entries.push(made.id)
        return made
      },
    },
    saveCreditLimit: deps.saveCreditLimit
      ? async (partnerId, creditLimit, note) => {
          if (!journal.credit_limit_before) {
            journal.credit_limit_before = { partner_id: partnerId, credit_limit: await deps.creditLimit(partnerId) }
          }
          return deps.saveCreditLimit!(partnerId, creditLimit, note)
        }
      : undefined,
    saveHouse: deps.saveHouse
      ? async (partnerId, house) => {
          if (!journal.house_before) {
            journal.house_before = { partner_id: partnerId, house: deps.isHouse ? await deps.isHouse(partnerId) : false }
          }
          return deps.saveHouse!(partnerId, house)
        }
      : undefined,
  }
  return { deps: tracked, journal }
}

/** Put back what a journaled operation wrote. Safe to run on an empty or partly written journal. */
export async function undoJournal(deps: MakerOrderDeps, journal: MakerOrderJournal | null | undefined) {
  if (!journal) return
  if (journal.created_entries?.length) await deps.entries.delete?.(journal.created_entries)
  if (journal.created_orders?.length) await deps.orders.delete?.(journal.created_orders)
  for (const { id, ...before } of journal.orders_before || []) {
    await deps.orders.update(id, before as Partial<MakerOrderRow>)
  }
  if (journal.credit_limit_before && deps.saveCreditLimit) {
    await deps.saveCreditLimit(
      journal.credit_limit_before.partner_id,
      journal.credit_limit_before.credit_limit,
      "Restored after a failed change"
    )
  }
  if (journal.house_before && deps.saveHouse) {
    await deps.saveHouse(journal.house_before.partner_id, journal.house_before.house)
  }
}

export function containerMakerOrderDeps(container: MedusaContainer): MakerOrderDeps {
  const svc: any = container.resolve(JYT_LINK_MODULE)
  const locking: any = container.resolve(Modules.LOCKING)
  const all = { take: 5000, order: { created_at: "ASC" } }
  return {
    items: { list: (filters) => svc.listLinkMakerItems(filters, all) },
    orders: {
      list: (filters) => svc.listLinkMakerOrders(filters, all),
      create: (row) => svc.createLinkMakerOrders(row),
      update: (id, patch) => svc.updateLinkMakerOrders({ id, ...patch }),
      delete: async (ids) => {
        await svc.deleteLinkMakerOrders(ids)
      },
    },
    entries: {
      list: (filters) => svc.listLinkDepositEntries(filters, all),
      create: (row) => svc.createLinkDepositEntries(row),
      delete: async (ids) => {
        await svc.deleteLinkDepositEntries(ids)
      },
    },
    payment: async (partnerId, txnid) => {
      const [row] = await svc.listLinkPayments({ partner_id: partnerId, txnid }, { take: 1 })
      return row ?? null
    },
    creditLimit: async (partnerId) => {
      const [account] = await svc.listLinkAccounts({ partner_id: partnerId }, { take: 1 })
      return Math.max(0, num(account?.credit_limit))
    },
    saveCreditLimit: async (partnerId, creditLimit, note) => {
      const [account] = await svc.listLinkAccounts({ partner_id: partnerId }, { take: 1 })
      if (account) await svc.updateLinkAccounts({ id: account.id, credit_limit: creditLimit, note })
      else await svc.createLinkAccounts({ partner_id: partnerId, credit_limit: creditLimit, note })
    },
    isHouse: async (partnerId) => {
      const [account] = await svc.listLinkAccounts({ partner_id: partnerId }, { take: 1 })
      return account?.house === true
    },
    saveHouse: async (partnerId, house) => {
      const [account] = await svc.listLinkAccounts({ partner_id: partnerId }, { take: 1 })
      if (account) await svc.updateLinkAccounts({ id: account.id, house })
      else await svc.createLinkAccounts({ partner_id: partnerId, credit_limit: 0, house })
    },
    lock: (key, fn) => locking.execute(key, fn),
    env: process.env,
  }
}
