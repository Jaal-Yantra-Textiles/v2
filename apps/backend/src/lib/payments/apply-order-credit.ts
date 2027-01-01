import { createOrderCreditLinesWorkflow } from "@medusajs/medusa/core-flows"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import * as Handlebars from "handlebars"

import { BOT_SUPPRESSED_SEND_ID } from "../bot-recipients"
import { EMAIL_TEMPLATES_MODULE } from "../../modules/email_templates"
import { PAYMENT_SCHEDULE_MODULE } from "../../modules/payment_schedule"
import { PARTNER_MODULE } from "../../modules/partner"
import { resolveRetailPartnerId } from "../../modules/partner_billing/resolve-retail-partner"
import { registerEmailTemplateHelpers } from "../../workflows/email/steps/fetch-email-template"
import { sendNotificationEmailWorkflow } from "../../workflows/email/workflows/send-notification-email"
import {
  ORDER_CREDIT_APPLIED_FROM,
  ORDER_CREDIT_APPLIED_HTML,
  ORDER_CREDIT_APPLIED_SUBJECT,
} from "./order-credit-applied-template"
import {
  CREDITS_APPLIED_METADATA_KEY,
  CREDIT_EMAILS_METADATA_KEY,
  ORDER_CREDIT_APPLIED_TEMPLATE,
  appendOrderMetadata,
  buildCreditEmailVars,
  type CreditEmailVars,
} from "./order-credit-email-vars"
import { planOrderCredit, round2, type ScheduleChange } from "./order-credit-plan"

/**
 * Credit a customer order and tell the buyer (order #5022).
 *
 * Core's `POST /admin/orders/:id/credit-lines` books a credit line but emits
 * no event, sends no email, and leaves our payment schedule asking for the old
 * balance. This does all three in one place:
 *
 *   1. core `createOrderCreditLinesWorkflow` (reference "order", the kind in
 *      metadata) — Medusa recomputes the order's totals;
 *   2. the payment schedule's `balance_amount` and `total_due` drop by the
 *      credit, so a later balance request asks for the right amount;
 *   3. the buyer is emailed (`order-credit-applied`), unless told not to.
 *
 * Every refusal is decided by `planOrderCredit`. After writing, the order and
 * schedule are READ BACK and the persisted values returned. A failed email
 * never throws: the credit has already been applied.
 */

export const CREDIT_KIND = "outside_payment"

export type ApplyOrderCreditInput = {
  order_id: string
  amount: number
  reason: string
  notify_customer?: boolean
  note?: string | null
  preview?: boolean
  applied_by?: string | null
}

const ORDER_FIELDS = [
  "id",
  "display_id",
  "email",
  "status",
  "currency_code",
  "sales_channel_id",
  "total",
  "summary",
  "metadata",
  "customer.first_name",
  "shipping_address.first_name",
  "billing_address.first_name",
  "credit_lines.id",
  "credit_lines.amount",
  "credit_lines.reference",
  "credit_lines.reference_id",
  "credit_lines.metadata",
  "credit_lines.created_at",
]

const readOrder = async (container: any, orderId: string) => {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: ORDER_FIELDS,
    filters: { id: orderId },
  })
  return data?.[0] ?? null
}

const pendingOf = (order: any): number | null => {
  const raw = order?.summary?.pending_difference
  if (raw === null || raw === undefined) return null
  const n = Number(typeof raw === "object" && "value" in raw ? raw.value : raw)
  return Number.isFinite(n) ? round2(n) : null
}

const scheduleView = (s: any) =>
  s
    ? {
        id: s.id,
        total_due: round2(Number(s.total_due)),
        deposit_amount: round2(Number(s.deposit_amount)),
        deposit_status: s.deposit_status ?? null,
        balance_amount: round2(Number(s.balance_amount)),
        balance_status: s.balance_status ?? null,
      }
    : null

const partnerNameFor = async (container: any, salesChannelId: string | null) => {
  try {
    const partnerId = await resolveRetailPartnerId(container, salesChannelId as any)
    if (!partnerId) return ""
    const partners: any = container.resolve(PARTNER_MODULE)
    const rows = await partners.listPartners({ id: partnerId }, { select: ["id", "name"] })
    return String(rows?.[0]?.name ?? "")
  } catch {
    return ""
  }
}

/** The live template row, or the code copy when no live row exists yet. */
const loadTemplate = async (container: any) => {
  try {
    const svc: any = container.resolve(EMAIL_TEMPLATES_MODULE)
    const row = await svc.getTemplateByKey(ORDER_CREDIT_APPLIED_TEMPLATE)
    return {
      subject: String(row.subject ?? ""),
      html: String(row.html_content ?? ""),
      from: row.from ?? ORDER_CREDIT_APPLIED_FROM,
      source: "live" as const,
    }
  } catch (e: any) {
    if (e instanceof MedusaError && e.type === MedusaError.Types.NOT_FOUND) {
      return {
        subject: ORDER_CREDIT_APPLIED_SUBJECT,
        html: ORDER_CREDIT_APPLIED_HTML,
        from: ORDER_CREDIT_APPLIED_FROM,
        source: "repo" as const,
      }
    }
    throw e
  }
}

export const renderCreditEmail = (
  template: { subject: string; html: string },
  vars: CreditEmailVars
) => {
  registerEmailTemplateHelpers()
  return {
    subject: Handlebars.compile(template.subject)(vars),
    html: Handlebars.compile(template.html)(vars),
  }
}

/** Re-read metadata right before writing so keys written meanwhile survive. */
const appendMetadata = async (
  container: any,
  orderId: string,
  key: Parameters<typeof appendOrderMetadata>[1],
  entry: Parameters<typeof appendOrderMetadata>[2]
) => {
  const orders: any = container.resolve(Modules.ORDER)
  const fresh = await readOrder(container, orderId)
  await orders.updateOrders([{ id: orderId, metadata: appendOrderMetadata(fresh?.metadata, key, entry) }])
}

export type CreditEmailOutcome = { sent: boolean; to: string | null; reason: string | null }

const sendCreditEmail = async (
  container: any,
  orderId: string,
  to: string | null,
  vars: CreditEmailVars,
  creditLineId: string | null
): Promise<CreditEmailOutcome> => {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  if (!to) {
    return { sent: false, to: null, reason: "Not sent: there is no buyer email on this order. Tell the buyer yourself." }
  }
  try {
    const { result } = await sendNotificationEmailWorkflow(container).run({
      input: { to, template: ORDER_CREDIT_APPLIED_TEMPLATE, data: vars as unknown as Record<string, any> },
    })
    if ((result as any)?.id === BOT_SUPPRESSED_SEND_ID) {
      return { sent: false, to, reason: "Not sent: the address is a known crawler address and mail to it is suppressed." }
    }
  } catch (e: any) {
    const reason = `Not sent: ${e?.message ?? String(e)}`
    logger.error?.(`[credit-email] order ${orderId} to ${to} failed: ${reason}`)
    return { sent: false, to, reason }
  }
  try {
    await appendMetadata(container, orderId, CREDIT_EMAILS_METADATA_KEY, {
      credit_line_id: creditLineId,
      to,
      sent_at: new Date().toISOString(),
    })
  } catch (e: any) {
    logger.warn?.(`[credit-email] order ${orderId}: sent, but stamping it on metadata failed: ${e?.message ?? e}`)
  }
  logger.info?.(`[credit-email] credit email for order ${orderId} (${vars.credit_amount}) sent to ${to}`)
  return { sent: true, to, reason: null }
}

export async function applyOrderCredit(container: any, input: ApplyOrderCreditInput) {
  const notify = input.notify_customer !== false
  const order = await readOrder(container, input.order_id)
  if (!order) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order ${input.order_id} not found`)
  }
  const schedules: any = container.resolve(PAYMENT_SCHEDULE_MODULE)
  const schedule = await schedules.findByOrderId(order.id).catch(() => null)

  const plan = planOrderCredit({
    amount: input.amount,
    order: { id: order.id, status: order.status, pending_difference: pendingOf(order) },
    schedule,
  })
  if (!plan.ok) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, plan.reason)
  }

  const to = String(order.email ?? "").trim() || null
  const partnerName = await partnerNameFor(container, order.sales_channel_id ?? null)
  const currency = String(order.currency_code ?? "").toLowerCase()

  if (input.preview) {
    const vars = buildCreditEmailVars({
      order,
      schedule,
      credit_amount: plan.amount,
      owed_after: plan.owed_after,
      reason: input.reason,
      note: input.note ?? null,
      partner_name: partnerName,
    })
    const template = await loadTemplate(container)
    const rendered = renderCreditEmail(template, vars)
    return {
      preview: true,
      applied: false,
      order_id: order.id,
      currency_code: currency,
      owed_before: plan.owed_before,
      credit: plan.amount,
      owed_after: plan.owed_after,
      schedule_change: plan.schedule_change,
      schedule: scheduleView(schedule),
      notify_customer: notify,
      email: {
        to,
        would_send: notify && Boolean(to),
        reason: !notify
          ? "notify_customer is false; no email would be sent."
          : to
            ? null
            : "There is no buyer email on this order; a send would fail.",
        subject: rendered.subject,
        html: rendered.html,
        from: template.from,
        template_source: template.source,
      },
    }
  }

  // 1. The credit line, through Medusa so it recomputes the totals.
  const appliedBy = input.applied_by ?? null
  const { result: created } = await createOrderCreditLinesWorkflow(container).run({
    input: {
      id: order.id,
      credit_lines: [
        {
          amount: plan.amount,
          reference: "order",
          reference_id: order.id,
          metadata: { kind: CREDIT_KIND, reason: input.reason, applied_by: appliedBy },
        },
      ],
    } as any,
  })
  const creditLineId: string | null = (created as any)?.[0]?.id ?? null

  // Prove the order moved BEFORE touching the schedule: a credit that did not
  // land must not leave a schedule asking for less than the order owes.
  const credited = await readOrder(container, order.id)
  const owedNow = pendingOf(credited)
  const orderMoved = owedNow !== null && Math.abs(owedNow - plan.owed_after) < 0.005

  const warnings: string[] = []
  let scheduleChange: ScheduleChange | null = null
  if (!orderMoved) {
    warnings.push(
      `CHECK BY HAND: the credit line did not land as planned (owed now ${owedNow}, expected ${plan.owed_after}). The payment schedule was NOT changed and no email was sent.`
    )
  } else if (plan.schedule_change) {
    // Re-read: the balance may have been raised between the plan and now.
    const current = await schedules.findByOrderId(order.id)
    if (current && String(current.balance_status ?? "not_due") === "not_due") {
      await schedules.updatePaymentSchedules({
        id: plan.schedule_change.id,
        total_due: plan.schedule_change.total_due.after,
        balance_amount: plan.schedule_change.balance_amount.after,
      })
      scheduleChange = plan.schedule_change
    } else {
      warnings.push(
        `CHECK BY HAND: the balance changed to "${current?.balance_status}" while the credit was applied; the payment schedule was NOT lowered.`
      )
    }
  }

  // Keep the why and who on the order: core drops a credit line's metadata.
  try {
    await appendMetadata(container, order.id, CREDITS_APPLIED_METADATA_KEY, {
      credit_line_id: creditLineId,
      amount: plan.amount,
      currency_code: currency,
      reason: input.reason,
      applied_by: appliedBy,
      applied_at: new Date().toISOString(),
    })
  } catch (e: any) {
    warnings.push(`The credit was applied, but recording its reason on the order failed: ${e?.message ?? e}`)
  }

  // Read it back: the response is not the record.
  const after = await readOrder(container, order.id)
  const scheduleAfter = schedule ? await schedules.findByOrderId(order.id) : null
  const owedAfter = pendingOf(after)
  const creditLine = (after?.credit_lines ?? []).find((c: any) => c.id === creditLineId) ?? null

  let email: CreditEmailOutcome
  if (!notify) {
    email = { sent: false, to, reason: "notify_customer was false; the buyer was not emailed." }
  } else if (!orderMoved) {
    email = { sent: false, to, reason: "Not sent: the credit did not land as planned; check the order first." }
  } else {
    const vars = buildCreditEmailVars({
      order: after ?? order,
      schedule: scheduleAfter,
      credit_amount: plan.amount,
      owed_after: owedAfter ?? plan.owed_after,
      reason: input.reason,
      note: input.note ?? null,
      partner_name: partnerName,
    })
    try {
      email = await sendCreditEmail(container, order.id, to, vars, creditLineId)
    } catch (e: any) {
      email = { sent: false, to, reason: `Not sent: ${e?.message ?? String(e)}` }
    }
  }

  return {
    preview: false,
    applied: true,
    order_id: order.id,
    currency_code: currency,
    credit: plan.amount,
    owed_before: plan.owed_before,
    owed_after: owedAfter,
    order_total: after?.total != null ? round2(Number(after.total)) : null,
    credit_line: creditLine
      ? {
          id: creditLine.id,
          amount: round2(Number(creditLine.amount)),
          reference: creditLine.reference ?? null,
          reference_id: creditLine.reference_id ?? null,
        }
      : null,
    schedule_change: scheduleChange,
    schedule: scheduleView(scheduleAfter),
    email,
    warnings,
  }
}
