/**
 * One partner's row on "Who to pay" (#2480): what we owe them, folded from the
 * three answers the payout screens already give.
 *
 *   1. NOT YET BILLED — work (`listPayableRuns`) and goods
 *      (`listPayableInventoryOrders`) that no payout claims yet.
 *   2. BILLED, NOT PAID — `outstanding` from the partner ledger fold.
 *
 * 🔑 Nothing here prices anything. A run's figure is `defaultRunLineAmount`,
 * the same function the create screen bills an untouched row with, and a goods
 * row's figure is the `amount` its own list offers. So "₹4,400 owed" on this
 * screen is ₹4,400 on the payout it prefills.
 *
 * 🔴 What is NOT counted as owed, and why each is still reported:
 *
 *   - `unknown` runs — a live payout for that design never said which run it
 *     paid for, so this run may already be inside it. Summing it into "owed"
 *     is exactly how the same garments get paid for twice. Counted and valued
 *     beside the total as `check_first`, never inside it.
 *   - runs with no price — no agreed rate, or a partly-billed TOTAL run whose
 *     remainder nobody has valued. An absent figure is not ₹0 owed, and it is
 *     not a number either; they are counted as `needs_price`.
 *   - order-backed runs — no design, no rate; the create screen asks a human to
 *     type the figure. Counted as `needs_price` too.
 *   - goods orders whose RECORDED payments already cover the offer (#2815) —
 *     paid outside the system, payment never matched to a bill. Counting them
 *     put Mondal (₹11,750) and Solanki (₹5,800) on the list though both were
 *     paid. Valued beside the total as `goods_possibly_prepaid_amount`.
 *   - anything under ₹1 (`OWED_DUST`) — rounding left over by a bill
 *     (₹6,600.06 billed, ₹6,600 paid) is not a partner to pay.
 *
 * PURE, so the arithmetic that decides who gets paid first is testable without
 * a database.
 */

import {
  defaultRunLineAmount,
  defaultRunQuantity,
} from "../../../../workflows/payment_submissions/lib/run-line-pricing"

export type PartnerOwedInput = {
  partner: { id: string; name?: string | null; handle?: string | null; status?: string | null }
  /** `listPayableRuns(...)` for this partner, as returned. */
  runs: {
    payable_runs: any[]
    order_runs: any[]
  }
  /** `listPayableInventoryOrders(...)` for this partner, as returned. */
  inventoryOrders: any[]
  /** `readPartnerLedger(...)` for this partner, as returned. */
  ledger: { entries: any[]; totals: any }
  /**
   * #2732 — `listPayableDropshipShipments(...)`: drop-ship orders this
   * supplier shipped and is still owed for (INR). Absent = none.
   */
  dropship?: Array<{ payable: number; shipped_at?: string | null; collected_by?: string; amount?: number }>
  /**
   * `listStoreSaleSettlements(...)`: sales on this seller's own store that
   * JYT collected and that are past the return window (INR). Absent = none.
   */
  storeSales?: Array<{ payable: number; delivered_at?: string | null; status?: string; amount?: number }>
}

export type PartnerOwedRow = {
  partner_id: string
  partner_name: string | null
  partner_handle: string | null
  partner_status: string | null
  /** `unbilled_work + unbilled_goods + billed_unpaid`. The sort key. */
  total_owed: number
  /** Runs a payout could be raised for right now, at the create screen's price. */
  unbilled_work: number
  unbilled_work_count: number
  /** Goods received (or advance due) and not yet claimed. */
  unbilled_goods: number
  unbilled_goods_count: number
  /** #2732 — drop-ship orders shipped and not yet on a payout (INR). */
  unbilled_dropship: number
  unbilled_dropship_count: number
  /** Sellers' shares of store sales past the return window, not yet paid (INR). */
  unbilled_store_sales: number
  unbilled_store_sales_count: number
  /**
   * Of `unbilled_goods`, orders where money ALREADY recorded against the order
   * meets what is offered. Reported, never subtracted — see
   * `PayableInventoryOrder.recorded_covers_amount`.
   */
  goods_possibly_prepaid_count: number
  /** Their value. NOT in `unbilled_goods` or `total_owed` (#2815). */
  goods_possibly_prepaid_amount: number
  /** Payouts raised and not yet settled: ledger `outstanding`. */
  billed_unpaid: number
  unpaid_payout_count: number
  /** Money recorded against what an unpaid payout bills — a double-pay hint. */
  recorded_against_open: number
  /**
   * Runs whose billing history cannot be verified, and pickup sales nobody has
   * said who holds the cash of. NOT in `total_owed`.
   */
  check_first_count: number
  check_first_amount: number
  /** Work done that carries no figure yet. NOT in `total_owed`. */
  needs_price_count: number
  /**
   * The oldest thing still owed: a run's completion, an order's date, or an
   * unpaid payout's submission. Null when nothing is owed.
   */
  oldest_unpaid_at: string | null
  /**
   * Set when anything owed is in a currency other than INR. The ledger has no
   * currency column (every row is rupees), so a mixed total is flagged rather
   * than silently summed as rupees.
   */
  mixed_currency: boolean
}

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * #2815 — below this, an amount is rounding, not money owed. Applied to each
 * figure before it is summed, so dust never puts a partner on the list.
 */
export const OWED_DUST = 1

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

const iso = (v: unknown): string | null => {
  if (!v) return null
  const d = new Date(v as any)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

const earliest = (dates: Array<string | null>): string | null =>
  dates.filter(Boolean).sort()[0] ?? null

export const summarizePartnerOwed = (input: PartnerOwedInput): PartnerOwedRow => {
  const { partner, runs, inventoryOrders, ledger, dropship, storeSales } = input
  const dates: Array<string | null> = []

  // ── 1a. WORK not yet billed ────────────────────────────────────────────
  let unbilledWork = 0
  let unbilledWorkCount = 0
  let checkFirstAmount = 0
  let checkFirstCount = 0
  let needsPrice = 0
  let mixedCurrency = false

  for (const run of runs.payable_runs || []) {
    const status = String(run?.billing_status || "")
    if (status === "billed") continue

    const amount = defaultRunLineAmount(run)

    if (status === "unknown") {
      checkFirstCount += 1
      checkFirstAmount += amount
      continue
    }
    if (status !== "clear" && status !== "partly_billed") continue

    if (amount >= OWED_DUST) {
      unbilledWork += amount
      unbilledWorkCount += 1
      if (String(run.currency_code || "inr").toLowerCase() !== "inr") mixedCurrency = true
      dates.push(iso(run.completed_at))
    } else if (defaultRunQuantity(run) > 0) {
      // Units to bill, no figure for them.
      needsPrice += 1
    }
    // Otherwise every unit MADE is already billed — the rest of the order is
    // not made yet, so nothing is owed and nothing needs a price.
  }

  /**
   * An order-backed group is unbilled until a live line names its runs. It
   * carries no figure (the create screen makes a human type one), so it is a
   * `needs_price`, never an amount.
   */
  for (const group of runs.order_runs || []) {
    if (group?.billing_status === "billed") continue
    needsPrice += 1
  }

  // ── 1b. GOODS not yet billed ───────────────────────────────────────────
  let unbilledGoods = 0
  let unbilledGoodsCount = 0
  let prepaidCount = 0
  let prepaidAmount = 0

  for (const order of inventoryOrders || []) {
    if (!order?.payable) continue
    const amount = num(order.amount)
    if (amount < OWED_DUST) continue
    if (order.recorded_covers_amount) {
      // Money already recorded against the order meets the offer: reported
      // beside the total, never inside it (#2815).
      prepaidCount += 1
      prepaidAmount += amount
      continue
    }
    unbilledGoods += amount
    unbilledGoodsCount += 1
    const currency = String(order.currency_code || "inr").toLowerCase()
    if (currency !== "inr") mixedCurrency = true
    dates.push(iso(order.order_date))
  }

  // ── 1c. DROP-SHIP orders shipped, not yet billed (#2732) ──────────────
  let unbilledDropship = 0
  let unbilledDropshipCount = 0
  for (const row of dropship || []) {
    if (row?.collected_by === "unsure") {
      checkFirstCount += 1
      checkFirstAmount += num(row.amount)
      continue
    }
    const amount = num(row?.payable)
    if (amount < OWED_DUST) continue
    unbilledDropship += amount
    unbilledDropshipCount += 1
    dates.push(iso(row.shipped_at))
  }

  // ── 1d. STORE SALES past the return window, not yet billed ────────────
  let unbilledStoreSales = 0
  let unbilledStoreSalesCount = 0
  for (const row of storeSales || []) {
    if (row?.status === "check_payment") {
      checkFirstCount += 1
      checkFirstAmount += num(row.amount)
      continue
    }
    const amount = num(row?.payable)
    if (amount < OWED_DUST) continue
    unbilledStoreSales += amount
    unbilledStoreSalesCount += 1
    dates.push(iso(row.delivered_at))
  }

  // ── 2. BILLED, NOT PAID ────────────────────────────────────────────────
  const totals = ledger?.totals || {}
  const outstanding = num(totals.outstanding)
  const billedUnpaid = outstanding >= OWED_DUST ? outstanding : 0
  if (totals.currency && String(totals.currency).toLowerCase() !== "inr") {
    mixedCurrency = true
  }

  let unpaidPayouts = 0
  for (const entry of ledger?.entries || []) {
    if (entry?.kind !== "payout") continue
    if (entry.status === "Rejected" || entry.status === "Paid") continue
    const left =
      num(entry.amount) - num(entry.settled_amount) - num(entry.credited_amount)
    if (left < OWED_DUST) continue
    unpaidPayouts += 1
    dates.push(iso(entry.submitted_at) || iso(entry.occurred_at))
  }

  const total = unbilledWork + unbilledGoods + unbilledDropship + unbilledStoreSales + billedUnpaid

  return {
    partner_id: String(partner.id),
    partner_name: partner.name ?? null,
    partner_handle: partner.handle ?? null,
    partner_status: partner.status ?? null,
    total_owed: round2(total),
    unbilled_work: round2(unbilledWork),
    unbilled_work_count: unbilledWorkCount,
    unbilled_goods: round2(unbilledGoods),
    unbilled_dropship: round2(unbilledDropship),
    unbilled_dropship_count: unbilledDropshipCount,
    unbilled_store_sales: round2(unbilledStoreSales),
    unbilled_store_sales_count: unbilledStoreSalesCount,
    unbilled_goods_count: unbilledGoodsCount,
    goods_possibly_prepaid_count: prepaidCount,
    goods_possibly_prepaid_amount: round2(prepaidAmount),
    billed_unpaid: round2(billedUnpaid),
    unpaid_payout_count: unpaidPayouts,
    recorded_against_open: round2(num(totals.recorded_against_open)),
    check_first_count: checkFirstCount,
    check_first_amount: round2(checkFirstAmount),
    needs_price_count: needsPrice,
    oldest_unpaid_at: earliest(dates),
    mixed_currency: mixedCurrency,
  }
}

/** Whether a row belongs on the screen at all: money owed, or work to look at. */
export const partnerNeedsAttention = (row: PartnerOwedRow): boolean =>
  row.total_owed > 0 || row.check_first_count > 0 || row.needs_price_count > 0

/**
 * #2815 — a partner record made for testing (`metadata.is_test: true`) is
 * never someone to pay. Left off "who to pay" unless the caller asks.
 */
export const isTestPartner = (partner: { metadata?: any } | null | undefined): boolean => {
  const flag = (partner?.metadata as any)?.is_test
  return flag === true || String(flag).toLowerCase() === "true"
}

/**
 * Most owed first; then rows with no money but something to look at; ties by
 * whoever has waited longest.
 */
export const comparePartnersOwed = (a: PartnerOwedRow, b: PartnerOwedRow): number => {
  if (b.total_owed !== a.total_owed) return b.total_owed - a.total_owed
  const aWait = a.oldest_unpaid_at || "9999"
  const bWait = b.oldest_unpaid_at || "9999"
  return aWait.localeCompare(bWait)
}
