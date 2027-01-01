/**
 * Emails to a drop-ship MAKER (#3096 follow-up): a new order to ship, and an
 * order they took on that was cancelled.
 *
 * 🔗 The buttons are plain links to the partner portal, where the maker is
 * signed in — there is no one-click action link. An email is forwarded,
 * scanned by link checkers and opened on shared machines; a link that accepts
 * an order or books a paid courier without a sign-in would act for whoever
 * holds it. (No signed, partner-bound action-link pattern exists here to
 * reuse, and building one is not worth it for a page one tap away.)
 *
 * Sent to the maker's active admins, owner first, once per (kind, order,
 * maker, address). Best-effort: never throws.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { INotificationModuleService } from "@medusajs/framework/types"
import * as Handlebars from "handlebars"

import { EMAIL_TEMPLATES_MODULE } from "../modules/email_templates"
import { UPDATES_FROM_EMAIL } from "./email-senders"
import { supplierRecipients } from "./enquiry-supplier-notice"

export const DROPSHIP_MAKER_NEW_TEMPLATE_KEY = "partner-dropship-new-order"
export const DROPSHIP_MAKER_CANCELLED_TEMPLATE_KEY = "partner-dropship-order-cancelled"

const wrap = (inner: string) =>
  `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#18181b">${inner}<p style="font-size:12px;color:#a1a1aa;margin-top:24px">Jaal Yantra Textiles · {{current_year}}</p></div>`
const p = (t: string) => `<p style="font-size:14px;line-height:1.6;color:#3f3f46">${t}</p>`
const button = (href: string, label: string) =>
  `<a href="${href}" style="display:inline-block;background:#18181b;color:#ffffff;text-decoration:none;font-size:13px;padding:10px 16px;border-radius:8px;margin-right:8px">${label}</a>`
const itemsList = `{{#if items.length}}<ul style="font-size:14px;line-height:1.6;color:#3f3f46;padding-left:18px">{{#each items}}<li>{{quantity}} × {{title}}{{#if variant_title}} ({{variant_title}}){{/if}}</li>{{/each}}</ul>{{/if}}`

export const DROPSHIP_MAKER_NEW_TEMPLATE = {
  template_key: DROPSHIP_MAKER_NEW_TEMPLATE_KEY,
  name: "Partner — New drop-ship order to ship",
  template_type: "partner",
  from: UPDATES_FROM_EMAIL,
  is_active: true,
  locale: "en",
  subject: "New order {{order_ref}} to ship for {{seller_name}}",
  variables: {
    greet_name: "Maker's first name",
    seller_name: "The seller the maker ships for",
    order_ref: "Order number, e.g. #5024",
    items: "List of { title, variant_title, quantity }",
    ship_to: "Destination town and PIN code, may be empty",
    order_url: "Portal page for the order (signed-in)",
    current_year: "Year",
  },
  html_content: wrap(
    `<h1 style="font-size:18px;margin:0 0 12px">A new order to ship</h1>` +
      p(`Hello {{greet_name}}, you have a new order to ship for <strong>{{seller_name}}</strong> (order {{order_ref}}). The buyer has paid.`) +
      itemsList +
      `{{#if ship_to}}${p("Ships to: <strong>{{ship_to}}</strong>")}{{/if}}` +
      p("Accept it so the seller knows you are packing it. When it is packed, book the courier label from the same page.") +
      `<p style="margin:16px 0">${button("{{order_url}}", "Accept or decline")}${button("{{order_url}}/create-shipment", "Book the label")}</p>` +
      p("Can't take it? Open the order and tell the seller why — it goes back to them.")
  ),
}

export const DROPSHIP_MAKER_CANCELLED_TEMPLATE = {
  template_key: DROPSHIP_MAKER_CANCELLED_TEMPLATE_KEY,
  name: "Partner — Drop-ship order cancelled",
  template_type: "partner",
  from: UPDATES_FROM_EMAIL,
  is_active: true,
  locale: "en",
  subject: "Order {{order_ref}} for {{seller_name}} was cancelled — don't ship it",
  variables: {
    greet_name: "Maker's first name",
    seller_name: "The seller",
    order_ref: "Order number",
    items: "List of { title, variant_title, quantity }",
    awb: "The label's waybill, may be empty",
    label_open: "True when the courier booking is still live (not yet cancelled at the courier)",
    current_year: "Year",
  },
  html_content: wrap(
    `<h1 style="font-size:18px;margin:0 0 12px">Order {{order_ref}} was cancelled</h1>` +
      p(`Hello {{greet_name}}, the order you took on for <strong>{{seller_name}}</strong> has been cancelled. Please do not ship it.`) +
      itemsList +
      `{{#if label_open}}${p("The courier booking (AWB <strong>{{awb}}</strong>) is still open. JYT or the seller will cancel it. Do not hand the parcel to the courier; if they come for it, tell them the order is cancelled.")}{{else}}{{#if awb}}${p("The courier label (AWB <strong>{{awb}}</strong>) was cancelled too. Do not hand the parcel to the courier; if they come for it, tell them it is cancelled.")}{{else}}${p("No courier label had been booked.")}{{/if}}{{/if}}` +
      p("Nothing is owed for this order. If you had already packed it, keep the pieces in your stock.")
  ),
}

export type MakerEmailFacts = {
  seller_name: string | null
  display_id: number | null
  order_id: string
  items: Array<{ title: string; variant_title?: string | null; quantity: number }>
  ship_to?: { city?: string | null; postal_code?: string | null } | null
  order_url: string
  awb?: string | null
  /** The courier booking is still live (cancel notice only). */
  label_open?: boolean
}

/** PURE — the template variables. */
export function makerEmailData(f: MakerEmailFacts, greetName: string | null, now = new Date()) {
  return {
    greet_name: greetName?.trim() || "there",
    seller_name: f.seller_name || "a seller on JYT",
    order_ref: f.display_id != null ? `#${f.display_id}` : f.order_id,
    items: f.items,
    ship_to: [f.ship_to?.city, f.ship_to?.postal_code].filter(Boolean).join(" "),
    order_url: f.order_url,
    awb: f.awb || "",
    label_open: f.label_open === true,
    current_year: String(now.getFullYear()),
  }
}

export type MakerEmailKind = "new" | "cancelled"

/** Email the maker's admins. Returns the addresses a send was queued for. */
export async function emailDropshipMaker(
  container: any,
  makerId: string,
  kind: MakerEmailKind,
  facts: MakerEmailFacts
): Promise<string[]> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: partners } = await query.graph({
      entity: "partners",
      fields: ["id", "admins.email", "admins.first_name", "admins.role", "admins.is_active"],
      filters: { id: makerId },
    })
    const { emails, first_name } = supplierRecipients(partners?.[0]?.admins)
    if (!emails.length) return []

    const builtIn = kind === "new" ? DROPSHIP_MAKER_NEW_TEMPLATE : DROPSHIP_MAKER_CANCELLED_TEMPLATE
    let template: any = builtIn
    try {
      const svc: any = container.resolve(EMAIL_TEMPLATES_MODULE)
      const row = await svc.getTemplateByKey(builtIn.template_key)
      if (row?.html_content && row?.subject) template = row
    } catch {
      // No admin row: the built-in copy is the template.
    }
    const data = makerEmailData(facts, first_name)
    const subject = Handlebars.compile(template.subject)(data)
    const html = Handlebars.compile(template.html_content)(data)
    const notifications = container.resolve(Modules.NOTIFICATION) as INotificationModuleService
    for (const email of emails) {
      await notifications.createNotifications({
        to: email,
        channel: "email",
        template: builtIn.template_key,
        receiver_id: makerId,
        trigger_type: kind === "new" ? "dropship.order_placed" : "dropship.order_cancelled",
        resource_type: "order",
        resource_id: facts.order_id,
        idempotency_key: `dropship-maker:${kind}:${facts.order_id}:${makerId}:${email}`,
        data: {
          ...data,
          _template_subject: subject,
          _template_html_content: html,
          _template_from: template.from || builtIn.from,
          _template_processed: true,
        },
      } as any)
    }
    return emails
  } catch (e: any) {
    logger?.warn?.(`[dropship-maker-email] ${kind} order=${facts.order_id} maker=${makerId}: ${e?.message || e}`)
    return []
  }
}
