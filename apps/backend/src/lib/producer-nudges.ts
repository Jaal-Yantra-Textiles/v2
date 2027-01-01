/**
 * Four reminders to a PRODUCER, each in the bell, on the phone and by email
 * (founder, 2026-12-31; the sentences are his, word for word):
 *  a) the fabric of a sample is not picked 2 days after the request;
 *  b) a maker's price is not accepted after 2 days, and once more after 5;
 *  c) JYT's fabric reached the maker;
 *  d) the full order's price runs out in 2 days.
 *
 * Nothing is stored about them: each round the rows as they are NOW say what is
 * due, so a reminder stops with whatever the producer did. Each has a fixed key,
 * so a round run twice, or two at once, sends nothing more.
 *
 * They go ONCE A NIGHT (founder, 2027-01-01), from the visual flow "Producer
 * reminders: nightly" through its node `producer_reminders`. No job runs them:
 * the flow is the only door, and its Active switch is the on/off.
 *
 * Off unless a start moment is given: the node's "start date", else
 * `PRODUCER_NUDGES` (`2027-01-05` = that day in India, or a full time with its
 * zone). Requests and fabric from before it never get one.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { DESIGN_INQUIRY_MODULE } from "../modules/design_inquiry"
import { picksOne } from "../modules/design_inquiry/lib/fabric-options"
import { estimateState } from "../modules/design_inquiry/lib/estimate"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { TIMEZONE_COUNTRY } from "../modules/analytics/country-from-timezone"
import { UPDATES_FROM_EMAIL } from "./email-senders"
import { emailPartner } from "./estimate-emails"
import { createPartnerNotification } from "./notifications/create-partner-notification"
import { readSampleHolds } from "./sample-first"

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
/** A request nobody picked a fabric for in this long is not reminded any more. */
const FABRIC_ASK_ENDS_DAYS = 14
/** Fabric counted in longer ago than this is no news. */
const ARRIVAL_NEWS_DAYS = 2
/**
 * What did not go out is tried again for this long after the first try. A round
 * is a night apart, so this covers the next night and not the one after.
 */
export const RETRY_MS = 36 * HOUR

/** When reminders start, or null: off. Anything that is not a date is off too. */
export function nudgesSince(value: string | undefined): Date | null {
  const v = value?.trim() ?? ""
  const at = /^\d{4}-\d{2}-\d{2}$/.test(v)
    ? `${v}T00:00:00+05:30`
    : /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/.test(v)
      ? v
      : null
  const d = at ? new Date(at) : null
  return d && !Number.isNaN(d.getTime()) ? d : null
}

/** The partner's own time from their country (its main zone); India when not known. */
export const zoneFor = (country: string | null | undefined): string =>
  Object.entries(TIMEZONE_COUNTRY).find(([, c]) => c === country?.trim().toUpperCase())?.[0] ?? "Asia/Kolkata"

const day = (at: Date, zone: string) =>
  at.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: zone })

export type Nudge = { key: string } & (
  | { kind: "pick_fabric" }
  | { kind: "price_waiting"; maker_id: string; until: Date }
  | { kind: "fabric_arrived"; maker_id: string; metres: string; fabric: string }
  | { kind: "price_ending"; until: Date }
  | { kind: "choose_drop"; supplier: string }
)

/** PURE. The approved words: the first sentence is the title and the subject. */
export function nudgeText(n: Nudge, names: { design: string; maker: string }, zone: string): { title: string; rest: string | null } {
  switch (n.kind) {
    case "pick_fabric":
      return { title: `Choose the fabric for your sample of ${names.design}.`, rest: "The maker starts when you have chosen." }
    case "price_waiting":
      return { title: `${names.maker} has sent a price for ${names.design}.`, rest: `It holds until ${day(n.until, zone)}.` }
    case "fabric_arrived":
      return { title: `${n.metres} of ${n.fabric} has reached ${names.maker} for ${names.design}.`, rest: null }
    case "price_ending":
      return { title: `Your price for ${names.design} holds until ${day(n.until, zone)}.`, rest: "Accept it to keep it." }
    case "choose_drop":
      return { title: "Choose where your fabric goes.", rest: `${n.supplier} is holding your fabric for "${names.design}". Tell them where to send it.` }
  }
}

const time = (v: Date | string) => new Date(v).getTime()

/** PURE. What one request calls for now. `acted_at`: when this answer was last accepted, also if that was taken back. */
export function nudgesOnRequest(
  inquiry: any,
  now: Date,
  more: { since: Date; held: (responseId: string) => boolean; acted_at: (responseId: string) => Date | null }
): Nudge[] {
  const responses: any[] = inquiry.responses ?? []
  if (inquiry.status !== "open" || inquiry.cancelled_at || inquiry.waits_to_send_at) return []
  if (time(inquiry.created_at) < more.since.getTime() || responses.some((r) => r.accepted_at)) return []
  const out: Nudge[] = []

  const age = now.getTime() - time(inquiry.created_at)
  const canStillAnswer = responses.some((r) => ["awaiting", "firm"].includes(estimateState(r, now)))
  if (picksOne(inquiry) && !inquiry.picked_fabric_id && canStillAnswer && age >= 2 * DAY && age < FABRIC_ASK_ENDS_DAYS * DAY) {
    out.push({ key: `producer-nudge:fabric:${inquiry.id}`, kind: "pick_fabric" })
  }

  for (const r of responses) {
    if (!r.firm_until || estimateState(r, now) !== "firm" || more.held(r.id)) continue
    const until = new Date(r.firm_until)
    const acted = more.acted_at(r.id)
    // The price of an approved sample was given long ago, on the sample: nobody "has sent" one now.
    const carried = !!inquiry.sample_of_inquiry_id && time(r.submitted_at) < time(inquiry.created_at)
    // Accepted and taken back: they have seen it. A price given again after that is a new one.
    if (acted && (carried || acted.getTime() >= time(r.submitted_at))) continue
    if (inquiry.sample_of_inquiry_id && until.getTime() - now.getTime() <= 2 * DAY) {
      out.push({ key: `producer-nudge:ending:${r.id}:${until.getTime()}`, kind: "price_ending", until })
      continue
    }
    const waited = now.getTime() - time(r.submitted_at)
    if (carried || waited < 2 * DAY) continue
    out.push({
      key: `producer-nudge:price:${r.id}:${time(r.submitted_at)}:${waited < 5 * DAY ? 1 : 2}`,
      kind: "price_waiting",
      maker_id: r.partner_id,
      until,
    })
  }
  return out
}

/** PURE. Fabric JYT sent that the maker has just counted in. Not what already lay there: that did not arrive. */
export function nudgeOnFabric(line: any, now: Date, since: Date): Nudge | null {
  const got = Math.round(Number(line.accepted_quantity ?? 0) * 1000) / 1000
  if (line.status !== "active" || line.source !== "jyt_location" || !line.maker_partner_id || !line.received_at || !(got > 0)) return null
  if (time(line.created_at) < since.getTime() || now.getTime() - time(line.received_at) >= ARRIVAL_NEWS_DAYS * DAY) return null
  const unit = String(line.unit ?? "Meter")
  return {
    key: `producer-nudge:arrived:${line.id}`,
    kind: "fabric_arrived",
    maker_id: line.maker_partner_id,
    metres: `${got} ${unit === "Meter" ? "m" : unit.toLowerCase()}`,
    fabric: line.title ?? "fabric",
  }
}

export const PRODUCER_NUDGE_TEMPLATE = {
  template_key: "partner-producer-nudge",
  name: "Partner — A reminder about your design",
  template_type: "partner",
  from: UPDATES_FROM_EMAIL,
  is_active: true,
  locale: "en",
  subject: "{{{title}}}",
  variables: {
    greet_name: "Producer's first name",
    title: "What it is about, one sentence",
    rest: "The second sentence, may be empty",
    design_url: "Portal page for the design (signed-in)",
    current_year: "Year",
  },
  html_content:
    `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#18181b">` +
    `<p style="font-size:14px;line-height:1.6;color:#3f3f46">Hello {{greet_name}},</p>` +
    `<p style="font-size:14px;line-height:1.6;color:#3f3f46">{{title}}{{#if rest}} {{rest}}{{/if}}</p>` +
    `<p style="margin:20px 0"><a href="{{design_url}}" style="display:inline-block;background:#18181b;color:#ffffff;text-decoration:none;font-size:13px;padding:10px 16px;border-radius:8px">Open the design</a></p>` +
    `<p style="font-size:12px;color:#a1a1aa;margin-top:24px">Jaal Yantra Textiles · {{current_year}}</p></div>`,
}

const oneLine = (v: unknown): string => String(v ?? "").replace(/\s+/g, " ").trim()

type About = { producer_id: string; design_id: string; resource_type: string; resource_id: string; url?: string }

/** Bell, phone and email. False when all of it went out before, or the design is gone. */
async function send(container: any, n: Nudge, about: About): Promise<boolean> {
  const [before] = await (container.resolve(Modules.NOTIFICATION) as any).listNotifications({ idempotency_key: n.key }, { take: 1 })
  if (before && Date.now() - time(before.created_at) > RETRY_MS) return false

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const maker_id = "maker_id" in n ? n.maker_id : null
  const [designs, partners] = await Promise.all([
    query.graph({ entity: "design", fields: ["id", "name"], filters: { id: about.design_id } }),
    query.graph({ entity: "partner", fields: ["id", "name", "country_code"], filters: { id: [about.producer_id, maker_id].filter(Boolean) } }),
  ])
  const design = designs.data[0]
  const producer = partners.data.find((p: any) => p.id === about.producer_id)
  if (!design || !producer) return false
  const names = {
    design: oneLine(design.name) || "your design",
    maker: oneLine(partners.data.find((p: any) => p.id === maker_id)?.name) || "A maker",
  }
  const text = nudgeText(n, names, zoneFor(producer.country_code))
  const url = about.url ?? `/designs/${about.design_id}`
  await createPartnerNotification(container, {
    partner_id: about.producer_id,
    title: text.title,
    description: text.rest,
    url,
    resource_type: about.resource_type,
    resource_id: about.resource_id,
    trigger_type: `producer_nudge_${n.kind}`,
    idempotency_key: n.key,
  })
  const portal = (process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com").replace(/\/+$/, "")
  await emailPartner(container, {
    partner_id: about.producer_id,
    template: PRODUCER_NUDGE_TEMPLATE as any,
    data: (name) => ({
      greet_name: oneLine(name) || "there",
      title: text.title,
      rest: text.rest ?? "",
      design_url: `${portal}${url}`,
      current_year: String(new Date().getFullYear()),
    }),
    trigger_type: `producer_nudge_${n.kind}`,
    inquiry_id: about.resource_id,
    resource_type: about.resource_type,
    key: n.key,
  })
  return !before
}

/** Read again just before sending: the producer may have acted since the list was made. */
async function dueOnRequest(container: any, inquiryId: string, now: Date, since: Date): Promise<{ inquiry: any; due: Nudge[] }> {
  const [inquiry] = await (container.resolve(DESIGN_INQUIRY_MODULE) as any).listDesignInquiries({ id: inquiryId }, { relations: ["responses"], take: 1 })
  const ids = (inquiry?.responses ?? []).map((r: any) => r.id)
  if (!ids.length) return { inquiry, due: [] }
  const [holds, jobs] = await Promise.all([
    readSampleHolds(container, ids),
    (container.resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillJobs(
      { design_inquiry_response_id: ids },
      { order: { created_at: "DESC" }, take: null }
    ),
  ])
  const due = nudgesOnRequest(inquiry, now, {
    since,
    held: (id) => holds.has(id),
    acted_at: (id) => {
      const job = jobs.find((j: any) => j.design_inquiry_response_id === id)
      return job ? new Date(job.created_at) : null
    },
  })
  return { inquiry, due }
}

/** Fabric taken for a sample asked for before reminders started. */
async function forOldRequest(container: any, line: any, since: Date): Promise<boolean> {
  if (!line.for_sample_response_id) return false
  const [r] = await (container.resolve(DESIGN_INQUIRY_MODULE) as any).listDesignInquiryResponses(
    { id: line.for_sample_response_id },
    { relations: ["inquiry"], take: 1 }
  )
  return !!r?.inquiry && time(r.inquiry.created_at) < since.getTime()
}

/**
 * One round. Returns the keys of the reminders that went out for the first time.
 * `start`: the flow node's start date; left out, `PRODUCER_NUDGES` is read.
 */
export async function runProducerNudges(container: any, now = new Date(), start?: string | null): Promise<string[]> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const given = start?.trim() || process.env.PRODUCER_NUDGES
  const since = nudgesSince(given)
  if (!since) {
    if (given) logger.warn("[producer-nudges] off: the start must be the date they start from, like 2027-01-05")
    return []
  }
  const sent: string[] = []
  const attempt = async (what: string, go: () => Promise<void>) => {
    try {
      await go()
    } catch (e: any) {
      logger.warn(`[producer-nudges] ${what}: ${e?.message ?? e}`)
    }
  }

  const open: any[] = await (container.resolve(DESIGN_INQUIRY_MODULE) as any).listDesignInquiries(
    { kind: "estimate", status: "open", cancelled_at: null, requested_by_partner_id: { $ne: null }, created_at: { $gte: since } },
    { select: ["id"], take: null }
  )
  for (const { id } of open) {
    await attempt(id, async () => {
      const { inquiry, due } = await dueOnRequest(container, id, now, since)
      for (const n of due) {
        const about = { producer_id: inquiry.requested_by_partner_id, design_id: inquiry.design_id, resource_type: "design_inquiry", resource_id: id }
        if (await send(container, n, about)) sent.push(n.key)
      }
    })
  }

  const arrived: any[] = await (container.resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillMaterials(
    { status: "active", source: "jyt_location", received_at: { $gte: new Date(now.getTime() - ARRIVAL_NEWS_DAYS * DAY) } },
    { take: null }
  )
  for (const line of arrived) {
    await attempt(line.id, async () => {
      const n = nudgeOnFabric(line, now, since)
      if (n && (await forOldRequest(container, line, since))) return
      const about = { producer_id: line.producer_partner_id, design_id: line.design_id, resource_type: "purchase_bill_material", resource_id: line.id }
      if (n && (await send(container, n, about))) sent.push(n.key)
    })
  }
  // Paid for with "decide later" and still no place: day 2, and again day 5.
  await attempt("drops", async () => {
    const { dropReminder } = require("./purchase-drop") as typeof import("./purchase-drop")
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "inventory_orders",
      fields: ["id", "status", "cancelled_at", "drop_choice", "drop_design_id", "buyer_partner_id", "supplier_partner_id", "bill.payments.status", "bill.payments.paid_at"],
      filters: { drop_choice: "later" },
    })
    for (const o of (data ?? []) as any[]) {
      await attempt(o.id, async () => {
        const paidAt = ((o.bill?.payments ?? []) as any[])
          .filter((p) => p?.status === "paid" && p.paid_at)
          .map((p) => time(p.paid_at))
          .sort((a, b) => a - b)[0]
        const r = dropReminder(o, paidAt ? new Date(paidAt) : null, now, since)
        if (!r || !o.drop_design_id || !o.buyer_partner_id) return
        const { data: sup } = await query.graph({ entity: "partners", fields: ["id", "name"], filters: { id: o.supplier_partner_id } })
        const n: Nudge = { key: r.key, kind: "choose_drop", supplier: oneLine(sup?.[0]?.name) || "The supplier" }
        const about = { producer_id: o.buyer_partner_id, design_id: o.drop_design_id, resource_type: "inventory_order", resource_id: o.id, url: `/orders/purchases/${o.id}` }
        if (await send(container, n, about)) sent.push(n.key)
      })
    }
  })
  return sent
}
