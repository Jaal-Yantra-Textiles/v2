/**
 * Emails for a producer's estimate request (#2753):
 *  - to the MAKER, when a producer asks for their price;
 *  - to the PRODUCER, when the maker sends a price, changes it, or says no.
 *
 * Until now both moments reached a partner only in the app (bell + push), plus
 * WhatsApp for the maker. A maker who never opens the portal, or a producer
 * with no phone app, had no other way to hear.
 *
 * The maker is never told who the producer is, as in the bell and WhatsApp.
 * Buttons are plain portal links (signed in), never one-click actions.
 * Best-effort: nothing here throws.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { INotificationModuleService } from "@medusajs/framework/types"
import * as Handlebars from "handlebars"

import { EMAIL_TEMPLATES_MODULE } from "../modules/email_templates"
import { PARTNER_ONBOARDING_PROFILE_MODULE } from "../modules/partner-onboarding-profile"
import { resolveRetailFeeRates } from "../modules/partner_billing/resolve-fee-rate"
import { formatMoney } from "../workflows/inventory_orders/lib/order-whatsapp-text"
import { UPDATES_FROM_EMAIL } from "./email-senders"
import { supplierRecipients } from "./enquiry-supplier-notice"

export const ESTIMATE_ASKED_TEMPLATE_KEY = "partner-estimate-request"
export const ESTIMATE_ANSWERED_TEMPLATE_KEY = "partner-estimate-answered"

const wrap = (inner: string) =>
  `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#18181b">${inner}<p style="font-size:12px;color:#a1a1aa;margin-top:24px">Jaal Yantra Textiles · {{current_year}}</p></div>`
const p = (t: string) => `<p style="font-size:14px;line-height:1.6;color:#3f3f46">${t}</p>`
const h1 = (t: string) => `<h1 style="font-size:18px;margin:0 0 12px">${t}</h1>`
const button = (href: string, label: string) =>
  `<p style="margin:20px 0"><a href="${href}" style="display:inline-block;background:#18181b;color:#ffffff;text-decoration:none;font-size:13px;padding:10px 16px;border-radius:8px">${label}</a></p>`
const facts = `<table style="font-size:14px;line-height:1.6;color:#3f3f46;border-collapse:collapse">{{#each facts}}<tr><td style="padding:2px 16px 2px 0;color:#71717a;vertical-align:top">{{label}}</td><td style="padding:2px 0">{{value}}</td></tr>{{/each}}</table>`

export const ESTIMATE_ASKED_TEMPLATE = {
  template_key: ESTIMATE_ASKED_TEMPLATE_KEY,
  name: "Partner — A producer asks for your price",
  template_type: "partner",
  from: UPDATES_FROM_EMAIL,
  is_active: true,
  locale: "en",
  subject: "A producer would like your price for {{{design_name}}}",
  variables: {
    greet_name: "Maker's first name",
    design_name: "The design",
    photo_url: "A picture of the design, may be empty",
    facts: "List of { label, value }: work, pieces, material, size",
    note: "The producer's note, may be empty",
    price_filled_in: "True when the maker's own saved rate filled in a price",
    commission_pct: "What JYT keeps of this maker's price, percent; empty when nothing, or not known",
    request_url: "Portal page for the request (signed-in)",
    current_year: "Year",
  },
  html_content: wrap(
    h1("A producer would like your price") +
      p("Hello {{greet_name}}, a producer would like to know what you would charge to make <strong>{{design_name}}</strong>.") +
      `{{#if photo_url}}<img src="{{photo_url}}" alt="{{design_name}}" width="280" style="max-width:100%;border-radius:8px;margin:0 0 12px" />{{/if}}` +
      facts +
      `{{#if note}}${p("Their note: {{note}}")}{{/if}}` +
      `{{#if price_filled_in}}${p("We have filled in a price from your saved rate. Please check it before you send it.")}{{else}}${p("Please enter your price per piece and how many days you need.")}{{/if}}` +
      `{{#if commission_pct}}${p("JYT keeps {{commission_pct}}% of your price. You will see exactly what you receive before you send it.")}{{/if}}` +
      button("{{request_url}}", "Give your price") +
      p("Can't make this one? Open the request and tell them, so they can ask someone else.")
  ),
}

export const ESTIMATE_ANSWERED_TEMPLATE = {
  template_key: ESTIMATE_ANSWERED_TEMPLATE_KEY,
  name: "Partner — A maker answered your request",
  template_type: "partner",
  from: UPDATES_FROM_EMAIL,
  is_active: true,
  locale: "en",
  subject:
    "{{#if declined}}{{{maker_name}}} can't make {{{design_name}}}{{else}}{{{maker_name}}} {{#if changed}}changed their price{{else}}sent a price{{/if}} for {{{design_name}}}: {{{total}}}{{/if}}",
  variables: {
    greet_name: "Producer's first name",
    maker_name: "The maker who answered",
    design_name: "The design",
    declined: "True when the maker can't make it",
    changed: "True when the maker had already sent a price",
    with_changes: "True when the maker can make it with changes",
    total: "Total price, formatted",
    facts: "List of { label, value }: price per piece, pieces, setup fee, total, days",
    note: "The maker's note, may be empty",
    firm_until: "The date the price holds until",
    design_url: "Portal page for the design (signed-in)",
    current_year: "Year",
  },
  html_content: wrap(
    `{{#if declined}}` +
      h1("{{maker_name}} can't make this one") +
      p("Hello {{greet_name}}, {{maker_name}} can't make <strong>{{design_name}}</strong>.") +
      `{{#if note}}${p("They said: {{note}}")}{{/if}}` +
      p("You can ask another maker from the design's page.") +
      button("{{design_url}}", "Open the design") +
      `{{else}}` +
      h1("{{#if changed}}{{maker_name}} changed their price{{else}}You have a price from {{maker_name}}{{/if}}") +
      p("Hello {{greet_name}}, here is what {{maker_name}} would charge to make <strong>{{design_name}}</strong>.") +
      facts +
      `{{#if with_changes}}${p("They can make it with some changes. Please read their note before you accept.")}{{/if}}` +
      `{{#if note}}${p("Their note: {{note}}")}{{/if}}` +
      `{{#if firm_until}}${p("This price holds until <strong>{{firm_until}}</strong>.")}{{/if}}` +
      button("{{design_url}}", "See the price") +
      `{{/if}}`
  ),
}

const day = (d: Date) =>
  d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })

/** PURE — a slug as words: `hand_embroidery` → "Hand embroidery". */
export const workName = (technique: string): string => {
  const words = String(technique ?? "").replace(/_/g, " ").trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** One line, so a name typed with a line break cannot break a subject. */
const oneLine = (v: unknown): string => String(v ?? "").replace(/\s+/g, " ").trim()

const portal = () => (process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com").replace(/\/+$/, "")

export type EstimateAskedFacts = {
  inquiry_id: string
  design_name: string
  facets: { technique: string; quantity: number; material?: string | null; size?: string | null }
  note?: string | null
  photo_url?: string | null
  price_filled_in: boolean
  /** JYT's share of this maker's price, basis points; null = not known. */
  commission_bps?: number | null
}

/** PURE — basis points as a percent: 1500 → "15", 1250 → "12.5". Empty for nothing or not known. */
export const commissionPct = (bps: number | null | undefined): string => {
  const n = Number(bps)
  return Number.isFinite(n) && n > 0 ? String(n / 100) : ""
}

/**
 * This maker's own rate, as their estimate page shows it. Null when it cannot
 * be read. `resolveRetailFeeRates` falls back to the default when the maker's
 * agreed rate cannot be read, which would tell them a wrong number, so that
 * read is tried first. Never throws.
 */
async function makerCommissionBps(container: any, makerId: string): Promise<number | null> {
  try {
    await container.resolve(PARTNER_ONBOARDING_PROFILE_MODULE).findByPartner(makerId)
    return (await resolveRetailFeeRates(container, { partnerId: makerId })).commission_bps
  } catch {
    return null
  }
}

/** PURE — the maker email's variables. */
export function estimateAskedData(f: EstimateAskedFacts, greetName: string | null, now = new Date()) {
  return {
    greet_name: oneLine(greetName) || "there",
    design_name: oneLine(f.design_name) || "a design",
    photo_url: /^https:\/\//i.test(f.photo_url ?? "") ? f.photo_url : "",
    facts: [
      { label: "Work", value: workName(f.facets.technique) },
      { label: "Pieces", value: String(f.facets.quantity) },
      { label: "Material", value: oneLine(f.facets.material) },
      { label: "Size", value: oneLine(f.facets.size) },
    ].filter((x) => x.value),
    note: f.note?.trim() || "",
    price_filled_in: f.price_filled_in,
    commission_pct: commissionPct(f.commission_bps),
    request_url: `${portal()}/inquiries/${f.inquiry_id}`,
    current_year: String(now.getFullYear()),
  }
}

export type EstimateAnsweredFacts = {
  design_id: string
  design_name: string
  maker_name: string | null
  verdict: "can_make" | "cannot_make" | "with_changes"
  changed: boolean
  currency_code?: string | null
  unit?: string | null
  unit_price?: number | null
  quantity?: number | null
  setup_fee?: number | null
  total?: number | null
  lead_time_days?: number | null
  firm_until?: Date | string | null
  note?: string | null
}

/** PURE — the producer email's variables. */
export function estimateAnsweredData(f: EstimateAnsweredFacts, greetName: string | null, now = new Date()) {
  const declined = f.verdict === "cannot_make"
  const money = (n: unknown) => formatMoney(Number(n) || 0, f.currency_code)
  const firm = f.firm_until ? new Date(f.firm_until) : null
  return {
    greet_name: oneLine(greetName) || "there",
    maker_name: oneLine(f.maker_name) || "A maker",
    design_name: oneLine(f.design_name) || "your design",
    declined,
    changed: !declined && f.changed,
    with_changes: f.verdict === "with_changes",
    total: declined ? "" : money(f.total),
    facts: declined
      ? []
      : [
          { label: `Price per ${oneLine(f.unit) || "piece"}`, value: money(f.unit_price) },
          { label: "Quantity", value: f.quantity ? String(f.quantity) : "" },
          { label: "Setup fee", value: Number(f.setup_fee) > 0 ? money(f.setup_fee) : "" },
          { label: "Total", value: money(f.total) },
          { label: "Days to make", value: f.lead_time_days ? String(f.lead_time_days) : "" },
        ].filter((x) => x.value),
    note: f.note?.trim() || "",
    firm_until: !declined && firm && !Number.isNaN(firm.getTime()) ? day(firm) : "",
    design_url: `${portal()}/designs/${f.design_id}`,
    current_year: String(now.getFullYear()),
  }
}

/** Email one partner's active admins. Returns the addresses a send was queued for; never throws. */
async function emailPartner(
  container: any,
  input: {
    partner_id: string
    template: typeof ESTIMATE_ASKED_TEMPLATE | typeof ESTIMATE_ANSWERED_TEMPLATE
    data: (greetName: string | null) => Record<string, any>
    trigger_type: string
    inquiry_id: string
    key: string
  }
): Promise<string[]> {
  const sent: string[] = []
  const builtIn = input.template
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: partners } = await query.graph({
      entity: "partners",
      fields: ["id", "admins.email", "admins.first_name", "admins.role", "admins.is_active"],
      filters: { id: input.partner_id },
    })
    const { emails, first_name } = supplierRecipients(partners?.[0]?.admins)
    if (!emails.length) return sent

    let template: any = builtIn
    try {
      const svc: any = container.resolve(EMAIL_TEMPLATES_MODULE)
      const row = await svc.getTemplateByKey(builtIn.template_key)
      if (row?.html_content && row?.subject) template = row
    } catch {
      // No admin row: the built-in copy is the template.
    }
    const data = input.data(first_name)
    const subject = Handlebars.compile(template.subject)(data)
    const html = Handlebars.compile(template.html_content)(data)
    const notifications = container.resolve(Modules.NOTIFICATION) as INotificationModuleService
    for (const email of emails) {
      await notifications.createNotifications({
        to: email,
        channel: "email",
        template: builtIn.template_key,
        // No receiver_id: the partner's bell lists every row addressed to them,
        // and this moment already has its own bell row.
        trigger_type: input.trigger_type,
        resource_type: "design_inquiry",
        resource_id: input.inquiry_id,
        idempotency_key: `${input.key}:${email}`,
        data: {
          ...data,
          _template_subject: subject,
          _template_html_content: html,
          _template_from: template.from || builtIn.from,
          _template_processed: true,
        },
      } as any)
      sent.push(email)
    }
  } catch (e: any) {
    try {
      const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
      logger?.warn?.(`[estimate-emails] ${input.trigger_type} → ${input.partner_id}: ${e?.message || e}`)
    } catch {
      // Nothing to log with; the request itself is saved.
    }
  }
  return sent
}

/** Tell a maker a producer would like their price. Once per maker per request. */
export const emailMakerEstimateAsked = async (
  container: any,
  makerId: string,
  responseId: string,
  f: EstimateAskedFacts
): Promise<string[]> => {
  const commission_bps = await makerCommissionBps(container, makerId)
  return emailPartner(container, {
    partner_id: makerId,
    template: ESTIMATE_ASKED_TEMPLATE,
    data: (name) => estimateAskedData({ ...f, commission_bps }, name),
    trigger_type: "estimate_request",
    inquiry_id: f.inquiry_id,
    key: `estimate-asked:${responseId}`,
  })
}

/** Tell the producer what a maker answered. Once per submission. */
export const emailProducerEstimateAnswered = (
  container: any,
  producerId: string,
  ids: { inquiry_id: string; response_id: string; submitted_at: Date },
  f: EstimateAnsweredFacts
): Promise<string[]> =>
  emailPartner(container, {
    partner_id: producerId,
    template: ESTIMATE_ANSWERED_TEMPLATE,
    data: (name) => estimateAnsweredData(f, name),
    trigger_type: "estimate_received",
    inquiry_id: ids.inquiry_id,
    key: `estimate-answered:${ids.response_id}:${ids.submitted_at.getTime()}`,
  })

/**
 * PURE — did this submission say something new? A maker who presses "Update"
 * without changing anything should not send the producer another email.
 */
export function estimateAnswerChanged(before: any, after: any): boolean {
  if (!before?.submitted_at) return true
  const n = (v: any) => (v === null || v === undefined || v === "" ? null : Number(v))
  if (before.verdict !== after.verdict) return true
  if ((before.notes ?? "") !== (after.notes ?? "")) return true
  return ["unit_price", "quantity", "setup_fee", "lead_time_days"].some((k) => n(before[k]) !== n(after[k]))
}
