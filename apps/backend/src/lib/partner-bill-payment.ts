import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { INotificationModuleService } from "@medusajs/framework/types"
import * as Handlebars from "handlebars"

import { createPayuLink } from "../api/admin/lib/create-payu-link"
import { alertUnmatchedPayuPayment } from "./payments/payu-payment-issues"
import { verifiedTxnIsFor, verifyPayuTransaction, type VerifyResult } from "../api/store/payu/lib/verify-payment"
import { EMAIL_TEMPLATES_MODULE } from "../modules/email_templates"
import { PARTNER_BILLING_MODULE } from "../modules/partner_billing"
import { PARTNER_PLAN_MODULE } from "../modules/partner-plan"
import { UPDATES_FROM_EMAIL } from "./email-senders"
import { MONTHLY_BILL_BILLING } from "./partner-plan-renewal-email"
import { alertAdmin } from "./payments/purchase-bill-payu"
import { verifyBalanceLinkViaOneApi } from "./payments/payu-balance"

/**
 * #2732 PR B — getting a monthly partner bill paid.
 *
 *  - send:     a PayU link (udf1 `ptbill:<bill id>`) + one email per stage
 *  - paid:     PayU webhook (re-verified with PayU, never trusted alone), or
 *              staff "mark paid" for a bank transfer → the plan renewals on the
 *              bill are completed and a paused plan is switched back on
 *  - unpaid:   reminder 10 days after sending; overdue at 14 (plan → past_due,
 *              its tools pause); ended at 21 (plan → expired)
 *
 * Stages are recorded on `metadata.bill_emails`, so every stage mails once.
 */

export const PARTNER_BILL_LINK_PREFIX = "ptbill:"
export const BILL_TEMPLATE_KEY = "partner-monthly-bill"
export const BILL_DUE_DAYS = 14
export const BILL_REMINDER_DAYS = 10
export const BILL_END_DAYS = 21
const DAY = 24 * 60 * 60 * 1000

export const partnerBillLinkRef = (billId: string) => `${PARTNER_BILL_LINK_PREFIX}${billId}`

export const partnerBillIdFromLinkRef = (udf1: unknown): string | null => {
  const s = String(udf1 ?? "")
  if (!s.startsWith(PARTNER_BILL_LINK_PREFIX)) return null
  return s.slice(PARTNER_BILL_LINK_PREFIX.length).trim() || null
}

export type BillStage = "issued" | "reminder" | "overdue" | "ended" | "paid_statement"

/** PURE — which email (if any) an OPEN bill is owed on `now`. */
export function billStage(bill: any, now: Date = new Date()): BillStage | null {
  if (!bill) return null
  if (bill.status === "paid") return bill.sent_at ? null : "paid_statement"
  if (bill.status !== "open") return null
  if (!bill.sent_at) return "issued"
  const age = now.getTime() - new Date(bill.sent_at).getTime()
  if (age >= BILL_END_DAYS * DAY) return "ended"
  if (age >= BILL_DUE_DAYS * DAY) return "overdue"
  if (age >= BILL_REMINDER_DAYS * DAY) return "reminder"
  return null
}

export const billAlreadyMailed = (bill: any, stage: BillStage) => !!bill?.metadata?.bill_emails?.[stage]

const inr = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(n)
const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })

/** PURE — template variables. */
export function billEmailData(bill: any, stage: BillStage, partner: { name?: string | null; first_name?: string | null }, portalUrl: string) {
  const start = new Date(bill.period_start)
  const sent = bill.sent_at ? new Date(bill.sent_at) : new Date()
  const lines = (Array.isArray(bill.lines) ? bill.lines : []).map((l: any) => ({
    label: l.label,
    amount: `${l.type === "discount" ? "− " : ""}${inr(Number(l.amount) || 0)}`,
  }))
  return {
    stage,
    is_issued: stage === "issued",
    is_reminder: stage === "reminder",
    is_overdue: stage === "overdue",
    is_ended: stage === "ended",
    is_statement: stage === "paid_statement",
    first_name: partner.first_name || partner.name || "there",
    partner_name: partner.name || "",
    month: start.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }),
    lines,
    total: inr(Math.max(0, Number(bill.plan_amount) + Number(bill.fees_amount) - Number(bill.discount_amount))),
    deducted: Number(bill.deducted_amount) > 0 ? inr(Number(bill.deducted_amount)) : null,
    amount_due: inr(Number(bill.amount_due) || 0),
    due_date: day(new Date(sent.getTime() + BILL_DUE_DAYS * DAY)),
    off_date: day(new Date(sent.getTime() + BILL_END_DAYS * DAY)),
    pay_url: bill.payment_url || `${portalUrl.replace(/\/$/, "")}/settings/plan`,
    current_year: new Date().getFullYear(),
  }
}

const P = `style="font-size:14px;line-height:1.6;color:#3f3f46"`
export const BILL_TEMPLATE = {
  template_key: BILL_TEMPLATE_KEY,
  name: "Partner — Monthly bill",
  template_type: "partner",
  from: UPDATES_FROM_EMAIL,
  is_active: true,
  locale: "en",
  subject:
    "{{#if is_issued}}Your JYT bill for {{month}}: {{amount_due}}{{/if}}{{#if is_reminder}}Reminder: your JYT bill for {{month}} is due on {{due_date}}{{/if}}{{#if is_overdue}}Overdue: your JYT bill for {{month}}{{/if}}{{#if is_ended}}Your JYT plan is switched off: bill for {{month}} unpaid{{/if}}{{#if is_statement}}Your JYT statement for {{month}}: nothing to pay{{/if}}",
  variables: {
    first_name: "Owner's first name",
    month: "Billed month, e.g. December 2026",
    lines: "Bill lines [{label, amount}]",
    total: "Bill total before deductions",
    deducted: "Taken from what JYT owes (or empty)",
    amount_due: "To pay by link",
    due_date: "Due date",
    off_date: "Date the plan switches off if unpaid",
    pay_url: "PayU link",
  },
  html_content: `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#18181b"><p ${P}>Hi {{first_name}},</p>{{#if is_issued}}<p ${P}>Here is your JYT bill for <strong>{{month}}</strong>.</p>{{/if}}{{#if is_statement}}<p ${P}>Here is your JYT statement for <strong>{{month}}</strong>. There is nothing to pay this month.</p>{{/if}}{{#if is_reminder}}<p ${P}>A reminder that your bill for <strong>{{month}}</strong> is due on <strong>{{due_date}}</strong>.</p>{{/if}}{{#if is_overdue}}<p ${P}>Your bill for <strong>{{month}}</strong> was due on {{due_date}}. Your plan's tools are paused until it is paid, and the plan switches off on <strong>{{off_date}}</strong>.</p>{{/if}}{{#if is_ended}}<p ${P}>Your bill for <strong>{{month}}</strong> is still unpaid, so your plan is switched off. Your shop and orders are safe. Paying the bill switches the plan back on.</p>{{/if}}<table style="width:100%;border-collapse:collapse;font-size:14px;color:#3f3f46;margin:12px 0">{{#each lines}}<tr><td style="padding:6px 0;border-bottom:1px solid #f4f4f5">{{label}}</td><td style="padding:6px 0;border-bottom:1px solid #f4f4f5;text-align:right;white-space:nowrap">{{amount}}</td></tr>{{/each}}<tr><td style="padding:6px 0"><strong>Total</strong></td><td style="padding:6px 0;text-align:right"><strong>{{total}}</strong></td></tr>{{#if deducted}}<tr><td style="padding:6px 0">Taken from what JYT owes you</td><td style="padding:6px 0;text-align:right">− {{deducted}}</td></tr>{{/if}}<tr><td style="padding:6px 0"><strong>To pay</strong></td><td style="padding:6px 0;text-align:right"><strong>{{amount_due}}</strong></td></tr></table>{{#unless is_statement}}<p style="margin:20px 0"><a href="{{pay_url}}" style="display:inline-block;background:#18181b;color:#ffffff;text-decoration:none;font-size:13px;padding:10px 16px;border-radius:8px">Pay {{amount_due}}</a></p>{{#if is_issued}}<p ${P}>Please pay by <strong>{{due_date}}</strong>.</p>{{/if}}{{/unless}}<p ${P}>If you have already paid, or have a question about a line, just reply to this email.</p><p style="font-size:12px;color:#a1a1aa;margin-top:24px">Jaal Yantra Textiles · {{current_year}}</p></div>`,
}

async function partnerContacts(container: any, partnerId: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "partners",
    fields: ["id", "name", "admins.email", "admins.first_name", "admins.phone", "admins.role", "admins.is_active"],
    filters: { id: partnerId },
  })
  const partner = data?.[0]
  const admins = (partner?.admins || []).filter((a: any) => a?.email && a?.is_active !== false)
  admins.sort((a: any, b: any) => (a.role === "owner" ? -1 : 0) - (b.role === "owner" ? -1 : 0))
  return {
    partner,
    admins,
    to: Array.from(new Set(admins.map((a: any) => String(a.email).trim().toLowerCase()))) as string[],
  }
}

/** A PayU link for the bill's amount due, saved on the bill. Reuses one already made. */
export async function ensureBillPaymentLink(container: any, bill: any): Promise<{ url: string | null; reason: string | null }> {
  if (bill.payment_url) return { url: bill.payment_url, reason: null }
  if (!(Number(bill.amount_due) > 0)) return { url: null, reason: "nothing to pay" }
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const { partner, admins } = await partnerContacts(container, bill.partner_id)
  const month = new Date(bill.period_start).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })
  const created = await createPayuLink(
    {
      amount: Number(bill.amount_due),
      description: `JYT bill for ${month} (${bill.id})`,
      customer: { name: partner?.name || undefined, email: admins[0]?.email || undefined, mobileNumber: admins[0]?.phone || undefined },
      reference: partnerBillLinkRef(bill.id),
    } as any,
    logger
  )
  if (!created.payment_link) {
    logger?.warn?.(`[partner-bill] PayU link not created for ${bill.id}: ${created.error ?? "no link"}`)
    return { url: null, reason: created.error ?? "PayU link not created" }
  }
  const billing: any = container.resolve(PARTNER_BILLING_MODULE)
  await billing.updatePartnerBills({ id: bill.id, payment_url: created.payment_link, payment_reference: created.invoice_number })
  bill.payment_url = created.payment_link
  bill.payment_reference = created.invoice_number
  return { url: created.payment_link, reason: null }
}

export type BillMailResult = { sent: boolean; stage?: BillStage; to?: string[]; subject?: string; reason?: string }

/**
 * Mail the bill's current stage (or `force` one) to the partner's admins and
 * record it. The issued mail makes the PayU link first and refuses to go
 * without one. Never throws.
 */
export async function mailPartnerBill(
  container: any,
  billId: string,
  opts: { dryRun?: boolean; now?: Date; force?: BillStage } = {}
): Promise<BillMailResult> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const billing: any = container.resolve(PARTNER_BILLING_MODULE)
    const bill = await billing.retrievePartnerBill(billId)
    const stage = opts.force ?? billStage(bill, opts.now)
    if (!stage) return { sent: false, reason: "nothing due" }
    if (!opts.force && billAlreadyMailed(bill, stage)) return { sent: false, stage, reason: "already mailed" }

    const { partner, admins, to } = await partnerContacts(container, bill.partner_id)
    if (!to.length) return { sent: false, stage, reason: "partner has no admin email" }

    if (stage !== "paid_statement" && !opts.dryRun) {
      const link = await ensureBillPaymentLink(container, bill)
      if (!link.url) return { sent: false, stage, reason: `no payment link: ${link.reason}` }
    }

    const portal = process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com"
    const data = billEmailData(bill, stage, { name: partner?.name, first_name: admins[0]?.first_name }, portal)
    let template: any = BILL_TEMPLATE
    try {
      const row = await container.resolve(EMAIL_TEMPLATES_MODULE).getTemplateByKey(BILL_TEMPLATE_KEY)
      if (row?.html_content && row?.subject) template = row
    } catch {
      /* built-in copy */
    }
    const subject = Handlebars.compile(template.subject)(data)
    const html = Handlebars.compile(template.html_content)(data)
    if (opts.dryRun) return { sent: false, stage, to, subject, reason: "dry run" }

    const notifications = container.resolve(Modules.NOTIFICATION) as INotificationModuleService
    for (const email of to) {
      await notifications.createNotifications({
        to: email,
        channel: "email",
        template: BILL_TEMPLATE_KEY,
        idempotency_key: `partner-bill:${bill.id}:${stage}${opts.force ? `:${Date.now()}` : ""}:${email}`,
        data: {
          ...data,
          _template_subject: subject,
          _template_html_content: html,
          _template_from: template.from || BILL_TEMPLATE.from,
          _template_processed: true,
        },
      } as any)
    }
    const now = new Date()
    await billing.updatePartnerBills({
      id: bill.id,
      sent_at: bill.sent_at ?? now,
      metadata: { ...(bill.metadata || {}), bill_emails: { ...(bill.metadata?.bill_emails || {}), [stage]: now.toISOString() } },
    })
    logger?.info?.(`[partner-bill] ${bill.id} (${bill.partner_id}): ${stage} → ${to.join(", ")}`)
    return { sent: true, stage, to, subject }
  } catch (e: any) {
    logger?.warn?.(`[partner-bill] mail ${billId} failed: ${e?.message ?? e}`)
    return { sent: false, reason: e?.message ?? String(e) }
  }
}

/**
 * A bill is paid (PayU, bank, or nothing was due): complete the plan renewals
 * it carried and switch the plan back on. Moves a period forward only when the
 * renewal's period runs past the subscription's. Safe to repeat.
 */
export async function onPartnerBillPaid(container: any, billId: string): Promise<{ payments_completed: number; subscriptions_reactivated: number }> {
  const plans: any = container.resolve(PARTNER_PLAN_MODULE)
  const pending: any[] = await plans.listSubscriptionPayments({ status: "pending" }, { take: null })
  const mine = pending.filter((p) => (p?.metadata as any)?.bill_id === billId)
  const now = new Date()
  for (const p of mine) {
    await plans.updateSubscriptionPayments({ id: p.id, status: "completed", paid_at: now })
  }
  const subIds = [...new Set(mine.map((p) => String(p.subscription_id)))]
  let reactivated = 0
  for (const subId of subIds) {
    const sub = await plans.retrievePartnerSubscription(subId).catch(() => null)
    if (!sub) continue
    const latest = mine
      .filter((p) => String(p.subscription_id) === subId && p.period_end)
      .sort((a, b) => new Date(b.period_end).getTime() - new Date(a.period_end).getTime())[0]
    const patch: any = { id: subId }
    if (latest && (!sub.current_period_end || new Date(latest.period_end) > new Date(sub.current_period_end))) {
      patch.current_period_start = latest.period_start
      patch.current_period_end = latest.period_end
    }
    if (sub.status === "past_due" || sub.status === "expired") {
      patch.status = "active"
      reactivated++
    }
    if (Object.keys(patch).length > 1) await plans.updatePartnerSubscriptions(patch)
  }
  return { payments_completed: mine.length, subscriptions_reactivated: reactivated }
}

/**
 * Claim an open bill as paid with ONE conditional UPDATE, so PayU's second
 * webhook (it sends two) and a racing staff click record it once.
 */
async function claimPaid(container: any, billId: string, reference: string | null): Promise<boolean> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const won = await pg.raw(
    `update partner_bill set status = 'paid', paid_at = now(), updated_at = now(),
       payment_reference = coalesce(?, payment_reference)
     where id = ? and status = 'open' and deleted_at is null returning id`,
    [reference, billId]
  )
  return (won?.rows ?? []).length > 0
}

export type SettleBillDeps = {
  /** `ref` is the udf1 the txn must have been paid against (PayU's answer must carry it). */
  verifyTransaction?: (txnid: string, minAmount?: number, ref?: string) => Promise<VerifyResult | null>
  verifyInvoice?: (invoice: string, minAmount?: number) => Promise<{ paid: boolean } | null>
}

/** The PayU link webhook for `ptbill:<id>`. Re-verifies with PayU before anything is recorded. */
export async function settlePartnerBillFromPayu(
  container: any,
  billId: string,
  payload: Record<string, any>,
  deps: SettleBillDeps = {}
): Promise<{ settled: boolean; bill_id: string; reason: string }> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const billing: any = container.resolve(PARTNER_BILLING_MODULE)
  const txnid = String(payload.txnid || "")
  const bill = await billing.retrievePartnerBill(billId).catch(() => null)
  if (!bill) return { settled: false, bill_id: billId, reason: "bill_not_found" }
  if (bill.status === "paid") {
    await onPartnerBillPaid(container, billId) // heals a half-finished first run
    return { settled: true, bill_id: billId, reason: "already_paid" }
  }

  const expected = Number(bill.amount_due)
  const verify =
    deps.verifyTransaction ??
    (async (id: string, min?: number) => {
      const key = process.env.PAYU_MERCHANT_KEY
      const salt = process.env.PAYU_MERCHANT_SALT
      if (!key || !salt || !id) return null
      return verifyPayuTransaction({ key, salt, mode: process.env.PAYU_MODE, txnid: id, minAmount: min })
    })
  const ref = partnerBillLinkRef(billId)
  let paid = false
  // The txnid recorded: only one PayU tied to THIS bill (else keep the invoice reference).
  let paidTxnid: string | null = null
  let answer: VerifyResult | null = null
  try {
    const v = await verify(txnid, expected, ref)
    answer = v
    if (v?.paid && verifiedTxnIsFor(v, ref)) {
      paid = true
      paidTxnid = txnid || null
    } else if (v?.paid) {
      // 🔴 A real payment, but PayU says it was for something else: never count it here.
      logger?.warn?.(`[partner-bill] txn ${txnid} is paid but not for bill ${billId}; not counting it`)
    }
  } catch (e: any) {
    logger?.warn?.(`[partner-bill] PayU verify error for txn ${txnid}: ${e?.message ?? e}`)
  }
  if (!paid && bill.payment_reference) {
    try {
      // The link's own invoice is ours, so money found there is this bill's.
      paid = !!(await (deps.verifyInvoice ?? verifyBalanceLinkViaOneApi)(String(bill.payment_reference), expected))?.paid
    } catch (e: any) {
      logger?.warn?.(`[partner-bill] PayU OneAPI check error for ${bill.payment_reference}: ${e?.message ?? e}`)
    }
  }
  if (!paid) {
    await alertUnmatchedPayuPayment(container, { claimed: ref, txnid, verified: answer })
    return { settled: false, bill_id: billId, reason: "not_verified" }
  }

  if (bill.status === "void") {
    await alertAdmin(
      container,
      "PayU payment on a void partner bill",
      `Partner bill ${billId} was voided but PayU confirmed a payment (txn ${txnid}, ₹${expected}). Refund it or re-open the bill.`
    )
    return { settled: false, bill_id: billId, reason: "bill_void" }
  }
  if (await claimPaid(container, billId, paidTxnid)) {
    logger?.info?.(`[partner-bill] ${billId} PAID over PayU — txn ${txnid}, ₹${expected}`)
  }
  await onPartnerBillPaid(container, billId)
  return { settled: true, bill_id: billId, reason: "paid" }
}

/** Staff: the partner paid outside PayU (bank transfer). `reference` is required. */
export async function markPartnerBillPaid(container: any, billId: string, reference: string) {
  const claimed = await claimPaid(container, billId, reference)
  const effects = await onPartnerBillPaid(container, billId)
  return { claimed, ...effects }
}

/**
 * Daily: mail what each open bill is owed, and pause / end the plan of a
 * partner whose bill is overdue. Returns one row per bill touched.
 */
export async function chasePartnerBills(container: any, opts: { now?: Date; dryRun?: boolean } = {}) {
  const now = opts.now ?? new Date()
  const billing: any = container.resolve(PARTNER_BILLING_MODULE)
  const plans: any = container.resolve(PARTNER_PLAN_MODULE)
  const open: any[] = await billing.listPartnerBills({ status: "open" }, { take: null })
  const rows: Array<{ bill_id: string; partner_id: string; stage: BillStage | null; mailed: boolean; plan: string | null; reason?: string }> = []
  for (const bill of open) {
    const stage = billStage(bill, now)
    if (!stage) continue
    let plan: string | null = null
    if ((stage === "overdue" || stage === "ended") && bill.subscription_id) {
      const target = stage === "overdue" ? "past_due" : "expired"
      const sub = await plans.retrievePartnerSubscription(bill.subscription_id).catch(() => null)
      const order = ["active", "past_due", "expired"]
      if (sub && order.indexOf(sub.status) >= 0 && order.indexOf(sub.status) < order.indexOf(target)) {
        plan = `${sub.status} → ${target}`
        if (!opts.dryRun) {
          await plans.updatePartnerSubscriptions({
            id: sub.id,
            status: target,
            metadata: { ...(sub.metadata || {}), billing: MONTHLY_BILL_BILLING },
          })
        }
      }
    }
    const mail = billAlreadyMailed(bill, stage)
      ? { sent: false, reason: "already mailed" }
      : await mailPartnerBill(container, bill.id, { now, dryRun: opts.dryRun })
    rows.push({ bill_id: bill.id, partner_id: bill.partner_id, stage, mailed: mail.sent, plan, reason: mail.reason })
  }
  return rows
}
