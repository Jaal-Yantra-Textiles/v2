import { MedusaError } from "@medusajs/framework/utils"

import { ORDER_APPROVAL_MODULE } from "../../modules/order-approval"
import { PAYMENT_SCHEDULE_MODULE } from "../../modules/payment_schedule"

/**
 * #5016 — the buyer keeps what was made and the rest is cancelled: stop asking
 * for the balance.
 *
 * The order total is NOT touched here. An order edit (or a refund) is what
 * changes what the order says is owed; this only marks the deposit schedule's
 * balance `waived`, which every collector already treats as terminal
 * (balance-collection, order-invoice, the Pending work board). The preview says
 * when the order itself still shows money outstanding, so nobody mistakes a
 * waived schedule for a tidied order.
 */

export type CancelRemainingSchedule = {
  id: string
  currency_code?: string | null
  total_due?: number | string | null
  deposit_amount?: number | string | null
  deposit_status?: string | null
  balance_amount?: number | string | null
  balance_status?: string | null
  balance_link_ref?: string | null
  metadata?: Record<string, unknown> | null
}

export type CancelRemainingPlan =
  | {
      ok: true
      schedule_id: string
      currency_code: string | null
      balance_stopped: number
      kept_paid: number
      warnings: string[]
    }
  | {
      ok: false
      code:
        | "no_schedule"
        | "already_waived"
        | "balance_paid"
        | "balance_raised"
        | "deposit_unpaid"
        | "reason_required"
      message: string
    }

/** PURE: may the remaining balance be stopped, and what does that leave? */
export function planCancelRemaining(input: {
  schedule: CancelRemainingSchedule | null | undefined
  reason: unknown
  /** What the ORDER still shows as owed (summary.pending_difference). */
  order_outstanding?: number | null
  /** The buyer's latest answer on the approval page, if any. */
  latest_approval_status?: string | null
}): CancelRemainingPlan {
  const { schedule } = input
  if (!schedule) {
    return {
      ok: false,
      code: "no_schedule",
      message:
        "This order has no deposit schedule, so there is no balance to stop. To cancel the whole order use cancel_order.",
    }
  }
  if (schedule.balance_status === "waived") {
    return { ok: false, code: "already_waived", message: "The remaining balance was already stopped." }
  }
  if (schedule.balance_status === "paid") {
    return {
      ok: false,
      code: "balance_paid",
      message: "The balance is already paid. Cancelling the rest now means a refund, not this.",
    }
  }
  /**
   * 🔴 A raised balance has a live pay link. The PayU webhook settles a balance
   * only while it is `due`, so waiving it under an open link would let the
   * buyer pay money we never record.
   */
  if (schedule.balance_status === "due") {
    return {
      ok: false,
      code: "balance_raised",
      message:
        "The balance has already been asked for and its pay link is live. Cancel that payment link first; otherwise a payment would land unrecorded.",
    }
  }
  if (schedule.deposit_status !== "paid") {
    return {
      ok: false,
      code: "deposit_unpaid",
      message: `The deposit is ${schedule.deposit_status ?? "unknown"}, so nothing was made yet. Cancel the order instead.`,
    }
  }
  const reason = typeof input.reason === "string" ? input.reason.trim() : ""
  if (!reason) {
    return {
      ok: false,
      code: "reason_required",
      message: "Say why the rest is cancelled (e.g. the buyer's words), so the record explains the missing money.",
    }
  }

  const warnings: string[] = []
  const outstanding = Number(input.order_outstanding ?? 0)
  if (outstanding > 0.01) {
    warnings.push(
      `The order itself still shows ${outstanding.toFixed(2)} outstanding. Edit the order to remove the cancelled pieces so its total matches what was paid.`
    )
  }
  if (input.latest_approval_status && input.latest_approval_status !== "cancel_requested") {
    warnings.push(
      `The buyer's latest answer on the approval page is "${input.latest_approval_status}", not a cancel request. Make sure they asked for this.`
    )
  }

  return {
    ok: true,
    schedule_id: schedule.id,
    currency_code: schedule.currency_code ?? null,
    balance_stopped: Number(schedule.balance_amount ?? 0),
    kept_paid: Number(schedule.deposit_amount ?? 0),
    warnings,
  }
}

const refusalType = (code: string) =>
  code === "reason_required" ? MedusaError.Types.INVALID_DATA : MedusaError.Types.NOT_ALLOWED

/**
 * Read the order's schedule and latest approval, plan, and (unless preview)
 * write `balance_status: waived` with who/why on the schedule's metadata.
 */
export async function cancelOrderRemaining(
  scope: any,
  input: { order_id: string; reason: unknown; actor: string | null; preview: boolean; now?: Date }
) {
  const now = input.now ?? new Date()
  const schedules: any = scope.resolve(PAYMENT_SCHEDULE_MODULE)
  const schedule = await schedules.findByOrderId(input.order_id)

  const query: any = scope.resolve("query")
  const { data: orders } = await query.graph({
    entity: "order",
    fields: ["id", "display_id", "summary.*"],
    filters: { id: input.order_id },
  })
  const order = orders?.[0]
  if (!order) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order ${input.order_id} not found`)
  }

  const approvals = await scope.resolve(ORDER_APPROVAL_MODULE).listForOrder(input.order_id)
  // The buyer's answer about the WHOLE order. Per-piece requests (and the
  // approvals a fulfilment records) are about one line and never ask to cancel
  // the rest, so they must not stand in for it (2026-12-20).
  const latest = (approvals ?? []).find((a: any) => !a.order_line_item_id) ?? null

  const plan = planCancelRemaining({
    schedule,
    reason: input.reason,
    order_outstanding: Number(order.summary?.pending_difference ?? 0),
    latest_approval_status: latest?.status ?? null,
  })
  if (!plan.ok) {
    throw new MedusaError(refusalType(plan.code), plan.message)
  }

  const reason = String(input.reason).trim()
  if (!input.preview) {
    await schedules.updatePaymentSchedules({
      id: schedule.id,
      balance_status: "waived",
      metadata: {
        ...(schedule.metadata ?? {}),
        remaining_cancelled: {
          at: now.toISOString(),
          by: input.actor,
          reason,
          balance_stopped: plan.balance_stopped,
          order_approval_id: latest?.status === "cancel_requested" ? latest.id : null,
        },
      },
    })
  }

  return {
    preview: input.preview,
    order_id: order.id,
    order_display_id: order.display_id ?? null,
    payment_schedule_id: plan.schedule_id,
    currency_code: plan.currency_code,
    balance_stopped: plan.balance_stopped,
    kept_paid: plan.kept_paid,
    reason,
    warnings: plan.warnings,
    message: input.preview
      ? `Would stop the remaining balance of ${plan.balance_stopped} ${plan.currency_code ?? ""}. Nothing written.`
      : `Stopped the remaining balance of ${plan.balance_stopped} ${plan.currency_code ?? ""}. Nothing more will be asked of the buyer.`,
  }
}
