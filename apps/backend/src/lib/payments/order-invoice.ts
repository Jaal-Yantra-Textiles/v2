import {
  formatMoney,
  readAmount,
} from "../../workflows/email/workflows/order-edit-confirmed-email-lib"
import type { BalanceSchedule } from "./balance-collection"

/**
 * Pure pieces of the customer invoice (#2480): bring a deposit schedule back in
 * line with its order, and the flat variables the `order-invoice` template
 * renders.
 *
 * ## Why a resync exists
 *
 * The schedule records the split agreed at checkout. An order edit afterwards
 * (order #5005, 2026-10-31: two robes, two tunics added) moves the ORDER's total
 * and pending difference but leaves the schedule's `balance_amount` where it
 * was. The balance workflow then refuses — correctly — because the two
 * disagree, and the hosted pay page would look for a collection of the OLD
 * amount. Nobody had a way to say "the edit was deliberate; bill the order".
 */

const cents = (n: number) => Math.round(n * 100)

export type ScheduleResyncPlan =
  | { action: "noop"; reason: string }
  | {
      action: "resync"
      schedule_id: string
      total_due: number
      balance_amount: number
      previous: { total_due: number | null; balance_amount: number | null }
      reason: string
    }
  | { action: "refuse"; reason: string }

/**
 * PURE: should the schedule be moved to the order's numbers, and to what.
 *
 * Only the BALANCE moves. The deposit is money already taken for an agreed
 * amount, so the resync is refused unless what the order says was paid is
 * exactly that deposit plus whatever was captured on the BALANCE's own
 * collection — anything else (an extra capture elsewhere, a refund) is a state
 * this does not reason about.
 *
 * A part-paid balance is the one extra case it does: order #5005 (2026-11-02)
 * paid 220.34 of a 347.36 balance because the Stripe session still carried the
 * pre-edit amount. The schedule's balance then moves to what is still owed, so
 * the next charge is the remainder and nothing already received is asked for
 * twice. `balance_captured` is what the caller measured on the order's
 * non-deposit collections; leaving it out keeps the old, stricter rule.
 */
export function planScheduleResync(input: {
  schedule: (BalanceSchedule & { deposit_status?: string | null }) | null | undefined
  order: {
    currency_code?: string | null
    total?: unknown
    summary?: { pending_difference?: unknown; paid_total?: unknown } | null
  }
  /** Money already captured on the balance's collection(s), not the deposit's. */
  balance_captured?: number | null
}): ScheduleResyncPlan {
  const { schedule, order } = input
  const balanceCaptured = Number(input.balance_captured) > 0 ? Number(input.balance_captured) : 0
  if (!schedule) {
    return { action: "noop", reason: "No payment schedule on this order." }
  }
  if (schedule.balance_status === "paid" || schedule.balance_status === "waived") {
    return { action: "noop", reason: `The balance is already ${schedule.balance_status}.` }
  }
  if (schedule.deposit_status !== "paid" && schedule.deposit_status !== "waived") {
    return {
      action: "refuse",
      reason: `The deposit is ${schedule.deposit_status ?? "unknown"}, so there is no balance to bill yet.`,
    }
  }
  if (
    schedule.currency_code &&
    order.currency_code &&
    schedule.currency_code.toLowerCase() !== order.currency_code.toLowerCase()
  ) {
    return {
      action: "refuse",
      reason: `The schedule is in ${schedule.currency_code} but the order is in ${order.currency_code}.`,
    }
  }

  const total = readAmount(order.total)
  const pending = readAmount(order.summary?.pending_difference)
  const paid = readAmount(order.summary?.paid_total) ?? 0
  const deposit = readAmount(schedule.deposit_amount) ?? 0
  const scheduledBalance = readAmount(schedule.balance_amount)
  const scheduledTotal = readAmount(schedule.total_due)

  if (total === null || pending === null) {
    return { action: "refuse", reason: "The order reports no total or pending difference." }
  }
  if (cents(pending) <= 0) {
    return { action: "noop", reason: "Nothing is outstanding on the order." }
  }
  if (
    scheduledBalance !== null &&
    scheduledTotal !== null &&
    cents(scheduledBalance) === cents(pending) &&
    cents(scheduledTotal) === cents(total)
  ) {
    return { action: "noop", reason: "The schedule already matches the order." }
  }
  if (cents(paid) !== cents(deposit + balanceCaptured)) {
    return {
      action: "refuse",
      reason: balanceCaptured
        ? `The order shows ${paid} paid but the deposit ${deposit} + balance received ${balanceCaptured} is ${deposit + balanceCaptured}; reconcile payments before rebilling the balance.`
        : `The order shows ${paid} paid but the deposit was ${deposit}; reconcile payments before rebilling the balance.`,
    }
  }
  if (cents(paid + pending) !== cents(total)) {
    return {
      action: "refuse",
      reason: `Paid ${paid} + outstanding ${pending} does not make the order total ${total}.`,
    }
  }

  return {
    action: "resync",
    schedule_id: schedule.id,
    total_due: total,
    balance_amount: pending,
    previous: { total_due: scheduledTotal, balance_amount: scheduledBalance },
    reason: balanceCaptured
      ? `Balance ${scheduledBalance ?? "—"} → ${pending}: ${balanceCaptured} of it already received, ${pending} still owed (total ${total}).`
      : `Balance ${scheduledBalance ?? "—"} → ${pending} to match the edited order (total ${total}).`,
  }
}

/**
 * Money captured on the order's NON-deposit collections — a balance part-paid
 * before the order was edited again. The deposit's collection is the
 * `completed` one (the same rule `pickOutstandingBalanceCollection` uses).
 */
export function capturedOnBalanceCollections(order: any): number {
  let total = 0
  for (const c of (order?.payment_collections ?? []) as any[]) {
    if (c?.status === "completed") continue
    for (const p of (c?.payments ?? []) as any[]) {
      if (p?.captured_at && !p?.canceled_at) total += Number(p.amount) || 0
    }
  }
  return Math.round(total * 100) / 100
}

export type OrderInvoiceLine = {
  title: string
  variant: string
  quantity: number
  unit_price: string
  line_total: string
  note: string
}

export type OrderInvoiceVars = {
  customer_first_name: string
  order_display_id: string | number
  lines: OrderInvoiceLine[]
  subtotal: string
  shipping: string
  order_total: string
  /**
   * Credits and discounts that take items + shipping down to the order total,
   * as "−A$30.00". Empty when there are none, so the template hides the row.
   */
  credits: string
  /** What the buyer has paid and kept: captured minus refunded. */
  paid: string
  /** Empty string when nothing is owed, so `{{#if balance_due}}` hides the block. */
  balance_due: string
  pay_url: string
  current_year: number
  order_id: string
  currency_code: string
}

/**
 * PURE: the FLAT variables the `order-invoice` template declares — flat for the
 * same reason as `buildOrderEditConfirmedVars` (a missing nested key renders
 * as nothing and says nothing).
 *
 * A zero-priced line keeps its row and reads "No charge", so a replacement sent
 * free is visible on the invoice rather than silently absent.
 */
export function buildOrderInvoiceVars(input: {
  order: any
  pay_url?: string | null
  now?: Date
}): OrderInvoiceVars {
  const { order } = input
  const currency = order?.currency_code ?? null
  const money = (v: unknown) => {
    const n = readAmount(v)
    return n === null ? "" : formatMoney(n, currency)
  }

  const firstName =
    order?.shipping_address?.first_name ||
    order?.billing_address?.first_name ||
    order?.customer?.first_name ||
    (order?.email ? String(order.email).split("@")[0] : "") ||
    "there"

  const lines: OrderInvoiceLine[] = (order?.items ?? []).map((item: any) => {
    const unit = readAmount(item?.unit_price) ?? 0
    const qty = readAmount(item?.quantity) ?? 0
    const variant = String(item?.variant_title ?? "").trim()
    return {
      title: String(item?.product_title || item?.title || "Item"),
      variant: variant && variant !== "Default variant" ? variant : "",
      quantity: qty,
      unit_price: cents(unit) === 0 ? "No charge" : formatMoney(unit, currency),
      line_total: cents(unit * qty) === 0 ? "No charge" : formatMoney(unit * qty, currency),
      note: cents(unit) === 0 ? "Replacement, sent at no charge" : "",
    }
  })

  /**
   * 🔴 `summary.paid_total` is GROSS: Lars's order #5022 showed "Paid A$195" on
   * an A$165 order with A$60 still due, because A$90 had been refunded. The
   * buyer reads that as being overcharged. Show what was paid and kept.
   */
  const grossPaid = readAmount(order?.summary?.paid_total) ?? 0
  const refunded = readAmount(order?.summary?.refunded_total) ?? 0
  const netPaid = Math.max(0, grossPaid - refunded)

  // Items + shipping above the total is a credit or discount; without a row
  // for it the invoice's own figures do not add up (A$180 + A$15 ≠ A$165).
  const itemsTotal = readAmount(order?.item_total ?? order?.subtotal)
  const shippingTotal = readAmount(order?.shipping_total) ?? 0
  const orderTotal = readAmount(order?.total)
  const creditAmount =
    itemsTotal !== null && orderTotal !== null ? itemsTotal + shippingTotal - orderTotal : 0
  const credits = cents(creditAmount) > 0 ? `−${formatMoney(creditAmount, currency)}` : ""

  const pending = readAmount(order?.summary?.pending_difference)
  const due = pending !== null && cents(pending) > 0 ? formatMoney(pending, currency) : ""

  return {
    customer_first_name: firstName,
    order_display_id: order?.display_id ?? "",
    lines,
    subtotal: money(order?.item_total ?? order?.subtotal),
    shipping: money(order?.shipping_total),
    order_total: money(order?.total),
    credits,
    paid: formatMoney(netPaid, currency),
    balance_due: due,
    pay_url: due ? String(input.pay_url ?? "") : "",
    current_year: (input.now ?? new Date()).getFullYear(),
    order_id: order?.id ?? "",
    currency_code: String(currency ?? "").toUpperCase(),
  }
}
