/**
 * Pure planning for `POST /admin/orders/:id/apply-credit` (order #5022).
 *
 * A buyer paid part of what she owed outside the system (A$30 by bank
 * transfer) and staff need it taken off what she still owes. Core's
 * `POST /admin/orders/:id/credit-lines` books the credit line, but our
 * deposit/balance flow charges the payment schedule's stored
 * `balance_amount` (see `planBalanceCollection`), so after a A$30 credit the
 * buyer would still be asked for the old A$90. This plan decides, in one
 * place, whether a credit is allowed and how the schedule must move with it.
 *
 * 🔴 A credit may never push an order into overpaid. It is capped by what the
 * order still owes (`summary.pending_difference`) AND, when a schedule exists,
 * by the schedule's unpaid balance: the schedule is what the balance request
 * charges, and lowering it below zero would be a refund nobody made.
 */

export type CreditPlanInput = {
  /** Major units, the credit to apply. */
  amount: number
  order: {
    id: string
    status?: string | null
    /** `order.summary.pending_difference`, major units. */
    pending_difference: number | null
  }
  schedule: {
    id: string
    total_due?: number | string | null
    deposit_amount?: number | string | null
    deposit_status?: string | null
    balance_amount?: number | string | null
    balance_status?: string | null
  } | null
}

export type ScheduleChange = {
  id: string
  total_due: { before: number; after: number }
  balance_amount: { before: number; after: number }
  /** Unchanged by a credit; reported so staff see the whole split. */
  deposit_amount: number
}

export type CreditPlan =
  | {
      ok: false
      code:
        | "bad_amount"
        | "order_canceled"
        | "nothing_owed"
        | "exceeds_owed"
        | "balance_raised"
        | "schedule_settled"
        | "exceeds_schedule_balance"
      reason: string
    }
  | {
      ok: true
      amount: number
      owed_before: number
      owed_after: number
      /** Null when the order has no payment schedule. */
      schedule_change: ScheduleChange | null
    }

export const round2 = (n: number) => Math.round(n * 100) / 100
const EPS = 0.005

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** What the order still owes after a credit; never below zero. */
export const owedAfterCredit = (owedBefore: number, amount: number): number =>
  Math.max(round2(owedBefore - amount), 0)

/**
 * How the schedule moves with a credit: balance and total both drop by it,
 * the deposit stays, so `deposit + balance = total` still holds.
 */
export const scheduleAfterCredit = (
  schedule: NonNullable<CreditPlanInput["schedule"]>,
  amount: number
): ScheduleChange => {
  const total = round2(num(schedule.total_due) ?? 0)
  const balance = round2(num(schedule.balance_amount) ?? 0)
  return {
    id: schedule.id,
    total_due: { before: total, after: round2(total - amount) },
    balance_amount: { before: balance, after: round2(balance - amount) },
    deposit_amount: round2(num(schedule.deposit_amount) ?? 0),
  }
}

export function planOrderCredit(input: CreditPlanInput): CreditPlan {
  const amount = round2(Number(input.amount))
  if (!Number.isFinite(amount) || !(amount > 0)) {
    return { ok: false, code: "bad_amount", reason: "The credit must be a positive amount." }
  }
  if (input.order.status === "canceled") {
    return { ok: false, code: "order_canceled", reason: "The order is cancelled; there is nothing to credit." }
  }

  const owed = round2(num(input.order.pending_difference) ?? 0)
  if (!(owed > EPS)) {
    return {
      ok: false,
      code: "nothing_owed",
      reason: `The order owes nothing (outstanding ${owed}), so a credit would make it overpaid. Use a refund instead.`,
    }
  }
  if (amount > owed + EPS) {
    return {
      ok: false,
      code: "exceeds_owed",
      reason: `The credit (${amount}) is more than the order still owes (${owed}). A credit can never make an order overpaid.`,
    }
  }

  const schedule = input.schedule
  if (!schedule) {
    return { ok: true, amount, owed_before: owed, owed_after: owedAfterCredit(owed, amount), schedule_change: null }
  }

  const status = String(schedule.balance_status ?? "not_due")
  if (status === "due" || status === "failed") {
    return {
      ok: false,
      code: "balance_raised",
      reason:
        `The balance has already been raised (status "${status}"): a payment link for the old amount is out. ` +
        "Handle that link first (let it be paid, or cancel it and reset the balance), then apply the credit.",
    }
  }
  if (status === "paid" || status === "waived") {
    return {
      ok: false,
      code: "schedule_settled",
      reason: `The balance on this order is already ${status}; there is no unpaid balance to take a credit off.`,
    }
  }

  const unpaidBalance = round2(num(schedule.balance_amount) ?? 0)
  if (amount > unpaidBalance + EPS) {
    return {
      ok: false,
      code: "exceeds_schedule_balance",
      reason: `The credit (${amount}) is more than the unpaid balance on the payment schedule (${unpaidBalance}).`,
    }
  }

  return {
    ok: true,
    amount,
    owed_before: owed,
    owed_after: owedAfterCredit(owed, amount),
    schedule_change: scheduleAfterCredit(schedule, amount),
  }
}
