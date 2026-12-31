import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { INotificationModuleService } from "@medusajs/framework/types"
import * as Handlebars from "handlebars"

import { EMAIL_TEMPLATES_MODULE } from "../modules/email_templates"
import { PARTNER_QUOTE_MODULE } from "../modules/partner-quote"
import { BOT_SUPPRESSED_SEND_ID } from "./bot-recipients"
import { createPartnerNotification } from "./notifications/create-partner-notification"
import { UPDATES_FROM_EMAIL } from "./email-senders"
import { EMAIL_SUPPRESSED_SEND_ID } from "./email-suppression-policy"

/**
 * #2856 — email a supplier when JYT sends them a producer's buying request
 * (a quote enquiry), so they know to open the partner app and quote.
 *
 * Sent only to suppliers newly invited (on create, or when admin adds them),
 * once per (enquiry, supplier, address) via the idempotency key. Never throws:
 * a failed email must not undo or fail the enquiry itself.
 *
 * The built-in copy below is the template; an admin template row with the same
 * key overrides it.
 */
export const ENQUIRY_INVITE_TEMPLATE_KEY = "partner-enquiry-invite"

export const ENQUIRY_INVITE_TEMPLATE = {
  template_key: ENQUIRY_INVITE_TEMPLATE_KEY,
  name: "Partner — Buying request to quote",
  template_type: "partner",
  from: UPDATES_FROM_EMAIL,
  is_active: true,
  locale: "en",
  subject: "New buying request: {{title}}",
  variables: {
    first_name: "Supplier owner's first name",
    producer_name: "The producer asking",
    title: "What they want (\"5 Pashminas\")",
    quantity: "How many, if given",
    details: "Details, if given",
    country: "Where it goes (ISO-2), if given",
    enquiry_url: "Partner portal → Orders → Buying requests → this request",
    current_year: "Year",
  },
  html_content: `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#18181b"><p style="font-size:14px;line-height:1.6;color:#3f3f46">Hi {{first_name}},</p><p style="font-size:14px;line-height:1.6;color:#3f3f46">{{producer_name}} is looking to buy, and we think you can help. Please send them a quote from your shop.</p><table style="font-size:14px;line-height:1.6;color:#3f3f46;border-collapse:collapse;margin:12px 0"><tr><td style="padding:2px 12px 2px 0;color:#71717a">Looking for</td><td style="padding:2px 0"><strong>{{title}}</strong></td></tr>{{#if quantity}}<tr><td style="padding:2px 12px 2px 0;color:#71717a">Quantity</td><td style="padding:2px 0">{{quantity}}</td></tr>{{/if}}{{#if country}}<tr><td style="padding:2px 12px 2px 0;color:#71717a">Ships to</td><td style="padding:2px 0">{{country}}</td></tr>{{/if}}</table>{{#if details}}<p style="font-size:14px;line-height:1.6;color:#3f3f46;white-space:pre-line">{{details}}</p>{{/if}}<p style="margin:20px 0"><a href="{{enquiry_url}}" style="display:inline-block;background:#18181b;color:#ffffff;text-decoration:none;font-size:13px;padding:10px 16px;border-radius:8px">Open and make a quote</a></p><p style="font-size:14px;line-height:1.6;color:#3f3f46">You set your own prices. If you can't help this time, you can decline on the same page. Questions? Just reply to this email.</p><p style="font-size:12px;color:#a1a1aa;margin-top:24px">Jaal Yantra Textiles · {{current_year}}</p></div>`,
}

/** PURE — the provider really sent it (a suppressed send is "success" with a placeholder id). */
export function isRealSend(
  row: { status?: string | null; external_id?: string | null; provider_id?: string | null } | null | undefined
): boolean {
  if (!row || row.status !== "success") return false
  const ext = String(row.external_id || "")
  // Medusa's `local` provider returns no id; it carries "email" only in
  // test/dev (prod email goes to Resend, which always returns an id).
  if (!ext) return row.provider_id === "local"
  return ext !== EMAIL_SUPPRESSED_SEND_ID && ext !== BOT_SUPPRESSED_SEND_ID
}

/** PURE — active admins' emails, owner first, de-duplicated and lower-cased. */
export function supplierRecipients(admins: any[] | null | undefined): { emails: string[]; first_name: string | null } {
  const active = (admins || []).filter((a: any) => a?.email && a?.is_active !== false)
  active.sort((a: any, b: any) => (a.role === "owner" ? -1 : 0) - (b.role === "owner" ? -1 : 0))
  return {
    emails: Array.from(new Set(active.map((a: any) => String(a.email).trim().toLowerCase()))),
    first_name: active[0]?.first_name ?? null,
  }
}

/** PURE — template data for one supplier. */
export function enquiryInviteData(
  enquiry: { id: string; title: string; details?: string | null; quantity?: number | null; destination_country_code?: string | null },
  producerName: string | null,
  firstName: string | null,
  portal: string,
  now: Date = new Date()
) {
  return {
    first_name: firstName || "there",
    producer_name: producerName || "A producer we work with",
    title: enquiry.title,
    quantity: enquiry.quantity ?? null,
    details: enquiry.details || null,
    country: enquiry.destination_country_code ? enquiry.destination_country_code.toUpperCase() : null,
    enquiry_url: `${portal.replace(/\/+$/, "")}/orders/enquiries/${enquiry.id}`,
    current_year: now.getFullYear(),
  }
}

export type EnquiryInviteRow = {
  supplier_partner_id: string
  to: string[]
  action: "sent" | "skipped" | "error"
  reason?: string
  /** The in-app bell row (and its phone push twin) was written. */
  app?: boolean
}

/** PURE — the bell / push copy for one supplier. */
export function enquiryInviteAppNotice(
  enquiry: { id: string; title: string; quantity?: number | null },
  producerName: string | null,
  /** The title then already says what and how many pieces. */
  fromShop = false
) {
  const what = enquiry.quantity && !fromShop ? `${enquiry.quantity} × ${enquiry.title}` : enquiry.title
  return {
    title: "New buying request",
    description: `${producerName || "A producer we work with"} is looking for ${what}. Send them a quote.`,
    url: `/orders/enquiries/${enquiry.id}`,
    resource_type: "quote_enquiry",
    resource_id: enquiry.id,
    trigger_type: "quote_enquiry_invite",
  }
}

export async function notifySuppliersOfEnquiry(
  container: any,
  input: { enquiryId: string; supplierPartnerIds: string[] }
): Promise<EnquiryInviteRow[]> {
  const rows: EnquiryInviteRow[] = []
  const ids = Array.from(new Set((input.supplierPartnerIds || []).filter(Boolean)))
  if (!ids.length) return rows
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const quoteService: any = container.resolve(PARTNER_QUOTE_MODULE)
    const [enquiry] = await quoteService.listPartnerQuoteEnquiries({ id: input.enquiryId }, { take: 1 })
    if (!enquiry || enquiry.status !== "open") {
      return ids.map((id) => ({ supplier_partner_id: id, to: [], action: "skipped", reason: "enquiry not open" }))
    }
    const { data: partners } = await query.graph({
      entity: "partners",
      fields: ["id", "name", "admins.email", "admins.first_name", "admins.role", "admins.is_active"],
      filters: { id: [enquiry.buyer_partner_id, ...ids].filter(Boolean) },
    })
    const byId = new Map<string, any>((partners || []).map((p: any) => [p.id, p]))
    // No producer = a buyer sent it from a shop (#2984): name them instead.
    const fromShop = !enquiry.buyer_partner_id
    const producerName = fromShop
      ? enquiry.for_customer_name || "A buyer"
      : byId.get(enquiry.buyer_partner_id)?.name ?? null

    let template: any = ENQUIRY_INVITE_TEMPLATE
    try {
      const row = await (container.resolve(EMAIL_TEMPLATES_MODULE) as any).getTemplateByKey(ENQUIRY_INVITE_TEMPLATE_KEY)
      if (row?.html_content && row?.subject) template = row
    } catch {
      // No admin row: the built-in copy is the template.
    }
    const portal = process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com"
    const notifications = container.resolve(Modules.NOTIFICATION) as INotificationModuleService

    for (const id of ids) {
      const supplier = byId.get(id)
      // Bell + phone push first, and whether or not they have an email: the
      // invite used to be email only, so a supplier who lives in the app never
      // heard of it (#3033 follow-up, maker asks).
      const app = supplier
        ? await createPartnerNotification(container, {
            partner_id: id,
            ...enquiryInviteAppNotice(enquiry, producerName, fromShop),
            idempotency_key: `enquiry-invite:${enquiry.id}:${id}:app`,
          })
        : false
      const { emails, first_name } = supplierRecipients(supplier?.admins)
      if (!supplier || !emails.length) {
        rows.push({ supplier_partner_id: id, to: [], action: "skipped", reason: "no admin email", app })
        continue
      }
      try {
        const data = enquiryInviteData(enquiry, producerName, first_name, portal)
        const subject = Handlebars.compile(template.subject)(data)
        const html = Handlebars.compile(template.html_content)(data)
        const delivered: string[] = []
        for (const email of emails) {
          const idempotency_key = `enquiry-invite:${enquiry.id}:${id}:${email}`
          await notifications.createNotifications({
            to: email,
            channel: "email",
            template: ENQUIRY_INVITE_TEMPLATE_KEY,
            idempotency_key,
            data: {
              ...data,
              _template_subject: subject,
              _template_html_content: html,
              _template_from: template.from || ENQUIRY_INVITE_TEMPLATE.from,
              _template_processed: true,
            },
          } as any)
          const [row] = await notifications.listNotifications({ idempotency_key } as any, { take: 1 })
          if (isRealSend(row)) delivered.push(email)
        }
        rows.push(
          delivered.length
            ? { supplier_partner_id: id, to: delivered, action: "sent", app }
            : { supplier_partner_id: id, to: emails, action: "skipped", reason: "suppressed or not delivered", app }
        )
      } catch (e: any) {
        rows.push({ supplier_partner_id: id, to: emails, action: "error", reason: String(e?.message || e).slice(0, 200), app })
      }
    }
  } catch (e: any) {
    console.warn(`[enquiry-invite] ${input.enquiryId}: ${String(e?.message || e)}`)
    for (const id of ids) {
      if (!rows.some((r) => r.supplier_partner_id === id)) {
        rows.push({ supplier_partner_id: id, to: [], action: "error", reason: "lookup failed" })
      }
    }
  }
  return rows
}
