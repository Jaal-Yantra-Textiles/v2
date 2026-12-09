import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { INotificationModuleService } from "@medusajs/framework/types"
import * as Handlebars from "handlebars"

import { EMAIL_TEMPLATES_MODULE } from "../modules/email_templates"
import { UPDATES_FROM_EMAIL } from "./email-senders"

/**
 * #2732 — remind a partner on a PAID plan that their month is ending, that the
 * payment is due, and that the plan has ended.
 *
 * Before this, `check-subscription-expiry` moved a paid plan to past_due on
 * the day it ran out and to expired 7 days later, and told nobody. A producer
 * (whose tools sit behind the ₹1,000 growth plan) simply lost them.
 *
 * Stages, each sent ONCE per billing period (recorded on the subscription's
 * `metadata.renewal_reminders`, keyed by period end + stage):
 *  - upcoming: an active paid plan ending within 3 days;
 *  - due:      the period ended and the payment is outstanding (past_due);
 *  - final:    past_due for 5+ days — 2 days before the plan switches off;
 *  - ended:    the plan expired.
 * Free plans renew themselves and are never mailed.
 */

export const RENEWAL_TEMPLATE_KEY = "partner-plan-renewal-reminder"
export const RENEWAL_REMINDERS_KEY = "renewal_reminders"
/** `subscription.metadata.billing` on a plan paid through the monthly partner bill. */
export const MONTHLY_BILL_BILLING = "monthly_bill"
/** The job expires a plan after this many days past due. */
export const GRACE_DAYS = 7
const UPCOMING_DAYS = 3
const FINAL_AFTER_DAYS = 5
const DAY = 24 * 60 * 60 * 1000

export type RenewalStage = "upcoming" | "due" | "final" | "ended"

/** PURE — which reminder (if any) a subscription is owed today. */
export function renewalReminderStage(sub: any, now: Date = new Date()): RenewalStage | null {
  const price = Number(sub?.plan?.price) || 0
  if (price <= 0 || !sub?.current_period_end) return null
  const end = new Date(sub.current_period_end).getTime()
  if (!Number.isFinite(end)) return null
  const t = now.getTime()
  // On the monthly bill (#2732) the plan pauses / ends on an unpaid BILL, and
  // the bill's own emails say so. Only "renews soon" still comes from here.
  if (sub?.metadata?.billing === MONTHLY_BILL_BILLING && sub.status !== "active") return null
  switch (sub.status) {
    case "active":
      return end > t && end - t <= UPCOMING_DAYS * DAY ? "upcoming" : null
    case "past_due":
      return t - end >= FINAL_AFTER_DAYS * DAY ? "final" : "due"
    case "expired":
      // Only a plan that ran out recently — never mail an ancient expiry.
      return t - end <= (GRACE_DAYS + 3) * DAY ? "ended" : null
    default:
      return null
  }
}

/** PURE — the dedupe key: one reminder per stage per billing period. */
export function renewalReminderKey(sub: any, stage: RenewalStage): string {
  return `${new Date(sub.current_period_end).toISOString().slice(0, 10)}:${stage}`
}

export function alreadyReminded(sub: any, stage: RenewalStage): boolean {
  return !!sub?.metadata?.[RENEWAL_REMINDERS_KEY]?.[renewalReminderKey(sub, stage)]
}

const money = (amount: number, currency: string) => {
  const code = (currency || "inr").toUpperCase()
  try {
    return new Intl.NumberFormat(code === "INR" ? "en-IN" : "en-GB", {
      style: "currency",
      currency: code,
      maximumFractionDigits: 0,
    }).format(amount)
  } catch {
    return `${code} ${amount}`
  }
}
const day = (d: Date) =>
  d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })

/** PURE — the template variables for one reminder. */
export function renewalEmailData(
  sub: any,
  stage: RenewalStage,
  partner: { name?: string | null; first_name?: string | null },
  portalUrl: string
) {
  const end = new Date(sub.current_period_end)
  const offOn = new Date(end.getTime() + GRACE_DAYS * DAY)
  return {
    stage,
    is_upcoming: stage === "upcoming",
    is_due: stage === "due" || stage === "final",
    is_final: stage === "final",
    is_ended: stage === "ended",
    first_name: partner.first_name || partner.name || "there",
    partner_name: partner.name || "",
    plan_name: sub.plan?.name || "your plan",
    amount: money(Number(sub.plan?.price) || 0, sub.plan?.currency_code || "inr"),
    period_end: day(end),
    switch_off_date: day(offOn),
    pay_url: `${portalUrl.replace(/\/$/, "")}/settings/plan`,
    current_year: new Date().getFullYear(),
  }
}

/**
 * The built-in copy, used when no active DB row has this key. A row made in
 * the admin (same key) overrides it, so the words can change without a deploy.
 */
export const RENEWAL_TEMPLATE = {
  template_key: RENEWAL_TEMPLATE_KEY,
  name: "Partner — Plan renewal reminder",
  template_type: "partner",
  from: UPDATES_FROM_EMAIL,
  is_active: true,
  locale: "en",
  subject:
    "{{#if is_upcoming}}Your JYT plan renews on {{period_end}}{{/if}}{{#if is_due}}{{#if is_final}}Last reminder: {{/if}}Your JYT plan payment of {{amount}} is due{{/if}}{{#if is_ended}}Your JYT plan has ended{{/if}}",
  variables: {
    first_name: "Partner owner's first name",
    plan_name: "Plan name, e.g. Your own payment account",
    amount: "Monthly price, formatted",
    period_end: "Date the current month ends",
    switch_off_date: "Date the plan switches off if unpaid",
    pay_url: "Partner portal plan page",
    is_upcoming: "Stage flag", is_due: "Stage flag", is_final: "Stage flag", is_ended: "Stage flag",
    current_year: "Year",
  },
  html_content: `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#18181b"><p style="font-size:14px;line-height:1.6;color:#3f3f46">Hi {{first_name}},</p>{{#if is_upcoming}}<p style="font-size:14px;line-height:1.6;color:#3f3f46">Your <strong>{{plan_name}}</strong> plan renews on <strong>{{period_end}}</strong>. The next month is <strong>{{amount}}</strong>.</p>{{/if}}{{#if is_due}}<p style="font-size:14px;line-height:1.6;color:#3f3f46">Your <strong>{{plan_name}}</strong> month ended on {{period_end}} and <strong>{{amount}}</strong> is due. Please pay by <strong>{{switch_off_date}}</strong>, or the plan's tools switch off on that day.</p>{{/if}}{{#if is_ended}}<p style="font-size:14px;line-height:1.6;color:#3f3f46">Your <strong>{{plan_name}}</strong> plan has ended because the payment of {{amount}} did not reach us. Your shop and orders are safe. Pay to switch the plan's tools back on.</p>{{/if}}<p style="margin:20px 0"><a href="{{pay_url}}" style="display:inline-block;background:#18181b;color:#ffffff;text-decoration:none;font-size:13px;padding:10px 16px;border-radius:8px">{{#if is_upcoming}}See your plan{{else}}Pay now{{/if}}</a></p><p style="font-size:14px;line-height:1.6;color:#3f3f46">If you have already paid, or have a question, just reply to this email.</p><p style="font-size:12px;color:#a1a1aa;margin-top:24px">Jaal Yantra Textiles · {{current_year}}</p></div>`,
}

export type RenewalReminderResult = { sent: boolean; to?: string[]; subject?: string; reason?: string }

/**
 * Mail the partner's admins the reminder for `stage` and record it on the
 * subscription. `dryRun` builds everything and sends nothing. Never throws.
 */
export async function sendRenewalReminder(
  container: any,
  sub: any,
  stage: RenewalStage,
  opts: { dryRun?: boolean; updateSubscription?: (id: string, metadata: any) => Promise<any> } = {}
): Promise<RenewalReminderResult> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    if (alreadyReminded(sub, stage)) return { sent: false, reason: "already reminded" }
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: partners } = await query.graph({
      entity: "partners",
      fields: ["id", "name", "admins.email", "admins.first_name", "admins.role", "admins.is_active"],
      filters: { id: sub.partner_id },
    })
    const partner = partners?.[0]
    if (!partner) return { sent: false, reason: `partner ${sub.partner_id} not found` }
    const admins = (partner.admins || []).filter((a: any) => a?.email && a?.is_active !== false)
    admins.sort((a: any, b: any) => (a.role === "owner" ? -1 : 0) - (b.role === "owner" ? -1 : 0))
    const to: string[] = Array.from(new Set(admins.map((a: any) => String(a.email).trim().toLowerCase())))
    if (!to.length) return { sent: false, reason: "partner has no admin email" }

    const portal = process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com"
    const data = renewalEmailData(sub, stage, { name: partner.name, first_name: admins[0]?.first_name }, portal)

    let template: any = RENEWAL_TEMPLATE
    try {
      const svc: any = container.resolve(EMAIL_TEMPLATES_MODULE)
      const row = await svc.getTemplateByKey(RENEWAL_TEMPLATE_KEY)
      if (row?.html_content && row?.subject) template = row
    } catch {
      // No admin row: the built-in copy is the template.
    }
    const subject = Handlebars.compile(template.subject)(data)
    const html = Handlebars.compile(template.html_content)(data)
    if (opts.dryRun) return { sent: false, to, subject, reason: "dry run" }

    const key = renewalReminderKey(sub, stage)
    const notifications = container.resolve(Modules.NOTIFICATION) as INotificationModuleService
    for (const email of to) {
      await notifications.createNotifications({
        to: email,
        channel: "email",
        template: RENEWAL_TEMPLATE_KEY,
        idempotency_key: `plan-renewal:${sub.id}:${key}:${email}`,
        data: {
          ...data,
          _template_subject: subject,
          _template_html_content: html,
          _template_from: template.from || RENEWAL_TEMPLATE.from,
          _template_processed: true,
        },
      } as any)
    }
    const metadata = {
      ...(sub.metadata || {}),
      [RENEWAL_REMINDERS_KEY]: {
        ...(sub.metadata?.[RENEWAL_REMINDERS_KEY] || {}),
        [key]: new Date().toISOString(),
      },
    }
    if (opts.updateSubscription) await opts.updateSubscription(sub.id, metadata)
    logger?.info?.(`[plan-renewal] ${sub.id} (${sub.partner_id}): ${stage} reminder → ${to.join(", ")}`)
    return { sent: true, to, subject }
  } catch (e: any) {
    logger?.warn?.(`[plan-renewal] ${sub?.id}: could not send the ${stage} reminder: ${e?.message || e}`)
    return { sent: false, reason: e?.message || String(e) }
  }
}
