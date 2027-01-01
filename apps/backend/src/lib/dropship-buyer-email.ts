import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { INotificationModuleService } from "@medusajs/framework/types"
import * as Handlebars from "handlebars"

import { EMAIL_TEMPLATES_MODULE } from "../modules/email_templates"
import { UPDATES_FROM_EMAIL } from "./email-senders"

/**
 * #2732 — tell the BUYER of a drop-ship order who is preparing it and how it
 * will reach them, the moment the maker books the courier.
 *
 * WHY ITS OWN MAIL
 * ----------------
 * Every label path creates its fulfilment through `ensureOrderFulfillment`,
 * which passes `no_notification: true` (since #441), so the generic
 * "order-fulfillment-created" mail never fires on any of them. That is right
 * for the house paths — the shipped mail follows with the tracking — but on a
 * drop-ship order the buyer heard nothing from the day they paid (order #5024:
 * paid 3 Dec, label booked 7 Dec, silence). The generic mail would not have
 * helped anyway: it carries neither the maker nor the waybill.
 *
 * What the buyer gets: the maker's name and town, the items, the courier and
 * the AWB with a tracking link. Never the seller's or the maker's price.
 *
 * Best-effort: the label is booked and paid for by the time this runs, so a
 * failed mail is logged and never fails the booking. Keyed per order AND
 * waybill, so a retry never mails twice, but a re-booked parcel does mail.
 */

export const DROPSHIP_PREPARING_TEMPLATE_KEY = "order-dropship-preparing"

/**
 * The built-in copy, used when no active DB row has this key. A row made in
 * the admin (same key) overrides it, so the words can change without a deploy.
 */
export const DROPSHIP_PREPARING_TEMPLATE = {
  template_key: DROPSHIP_PREPARING_TEMPLATE_KEY,
  name: "Customer — Drop-ship order being prepared by the maker",
  template_type: "customer",
  from: UPDATES_FROM_EMAIL,
  is_active: true,
  locale: "en",
  subject: "{{maker_name}} is preparing your order {{order_display_id}}",
  variables: {
    customer_name: "Buyer's first name",
    order_display_id: "Human-readable order number, e.g. #5024",
    maker_name: "The maker packing the order",
    maker_place: "Maker's town and state, may be empty",
    items: "List of { title, quantity }",
    carrier: "Courier name, e.g. DTDC",
    awb: "Courier tracking number",
    tracking_url: "Link to track the parcel, may be empty",
    current_year: "Year",
  },
  html_content: `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#18181b"><h1 style="font-size:18px;margin:0 0 12px">Your order {{order_display_id}} is being prepared</h1><p style="font-size:14px;line-height:1.6;color:#3f3f46">Hi {{customer_name}}, your order is with <strong>{{maker_name}}</strong>{{#if maker_place}} in {{maker_place}}{{/if}}, the makers of your piece. They are packing it now and will send it straight to you.</p>{{#if items.length}}<ul style="font-size:14px;line-height:1.6;color:#3f3f46;padding-left:18px">{{#each items}}<li>{{quantity}} × {{title}}</li>{{/each}}</ul>{{/if}}<div style="background:#f4f4f5;padding:16px 18px;border-radius:10px;margin:16px 0"><p style="font-size:13px;line-height:1.7;color:#3f3f46;margin:0">Courier: <strong>{{carrier}}</strong><br>Tracking number (AWB): <strong>{{awb}}</strong></p>{{#if tracking_url}}<p style="margin:12px 0 0"><a href="{{tracking_url}}" style="display:inline-block;background:#18181b;color:#ffffff;text-decoration:none;font-size:13px;padding:10px 16px;border-radius:8px">Track your parcel</a></p>{{/if}}</div><p style="font-size:14px;line-height:1.6;color:#3f3f46">The courier collects the parcel from the maker, usually within a day or two. Tracking starts moving once it is picked up, and we will email you again when it is on its way.</p><p style="font-size:14px;line-height:1.6;color:#3f3f46">If you have a question, just reply to this email.</p><p style="font-size:12px;color:#a1a1aa;margin-top:24px">Jaal Yantra Textiles · {{current_year}}</p></div>`,
}

const CARRIER_NAMES: Record<string, string> = {
  dtdc: "DTDC",
  delhivery: "Delhivery",
  shiprocket: "Shiprocket",
  bluedart: "Blue Dart",
}

/** PURE — "dtdc" → "DTDC"; unknown carriers keep their own spelling, capitalised. */
export function carrierDisplayName(carrier?: string | null): string {
  const c = String(carrier || "").trim()
  if (!c) return "Courier"
  return CARRIER_NAMES[c.toLowerCase()] ?? c.charAt(0).toUpperCase() + c.slice(1)
}

export type DropshipPreparingFacts = {
  order: {
    id: string
    display_id?: number | string | null
    shipping_address?: { first_name?: string | null } | null
    customer?: { first_name?: string | null } | null
    items?: Array<{ title?: string | null; product_title?: string | null; quantity?: number | null; detail?: { quantity?: number | null } | null }> | null
  }
  maker_name: string
  maker_city?: string | null
  maker_province?: string | null
  carrier?: string | null
  awb: string
  tracking_url?: string | null
  now?: Date
}

/** PURE — the template variables for the buyer mail. */
export function dropshipPreparingEmailData(f: DropshipPreparingFacts) {
  const first =
    f.order.shipping_address?.first_name?.trim() || f.order.customer?.first_name?.trim() || "there"
  const place = [f.maker_city, f.maker_province].map((s) => s?.trim()).filter(Boolean).join(", ")
  const items = (f.order.items || [])
    .map((i) => ({
      title: (i.title || i.product_title || "").trim(),
      quantity: Number(i.detail?.quantity ?? i.quantity) || 1,
    }))
    .filter((i) => i.title)
  return {
    customer_name: first,
    order_display_id: f.order.display_id ? `#${f.order.display_id}` : f.order.id,
    order_id: f.order.id,
    maker_name: f.maker_name,
    maker_place: place,
    items,
    carrier: carrierDisplayName(f.carrier),
    awb: f.awb,
    tracking_url: f.tracking_url || "",
    current_year: String((f.now ?? new Date()).getFullYear()),
  }
}

export type DropshipPreparingResult = {
  sent: boolean
  to?: string
  awb?: string
  subject?: string
  reason?: string
}

/**
 * Read the order's drop-ship maker and live waybill, and mail the buyer.
 * `dryRun` builds everything and sends nothing. Never throws.
 */
export async function emailBuyerDropshipPreparing(
  container: any,
  orderId: string,
  opts: { dryRun?: boolean } = {}
): Promise<DropshipPreparingResult> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: orders } = await query.graph({
      entity: "order",
      fields: [
        "id",
        "display_id",
        "email",
        "metadata",
        "shipping_address.first_name",
        "customer.first_name",
        "items.title",
        "items.product_title",
        "items.detail.quantity",
        "fulfillments.id",
        "fulfillments.canceled_at",
        "fulfillments.created_at",
        "fulfillments.data",
        "fulfillments.labels.tracking_number",
        "fulfillments.labels.tracking_url",
      ],
      filters: { id: orderId },
    })
    const order = orders?.[0]
    if (!order) return { sent: false, reason: "order not found" }
    if (!order.email) return { sent: false, reason: "order has no email" }

    const supplier = (order.metadata as any)?.dropship_supplier
    const makerId: string | undefined = supplier?.partner_id
    if (!makerId) return { sent: false, reason: "not a drop-ship order (no dropship_supplier)" }

    const live = (order.fulfillments || [])
      .filter((f: any) => !f?.canceled_at)
      .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    let awb = ""
    let trackingUrl = ""
    let carrier = ""
    for (const f of live) {
      const label = (f.labels || []).find((l: any) => l?.tracking_number)
      const dataAwb = f.data?.tracking_number || f.data?.waybill || f.data?.provider_refs?.awb
      if (label?.tracking_number || dataAwb) {
        awb = label?.tracking_number || dataAwb
        trackingUrl = label?.tracking_url || f.data?.tracking_url || ""
        carrier = f.data?.carrier || ""
        break
      }
    }
    if (!awb) return { sent: false, reason: "no waybill booked yet" }

    const { data: partners } = await query.graph({
      entity: "partners",
      fields: ["id", "name"],
      filters: { id: makerId },
    })
    const makerName = partners?.[0]?.name?.trim()
    if (!makerName) return { sent: false, reason: `maker ${makerId} not found` }

    let city: string | null = null
    let province: string | null = null
    if (supplier?.location_id) {
      const { data: locs } = await query
        .graph({
          entity: "stock_location",
          fields: ["id", "address.city", "address.province"],
          filters: { id: supplier.location_id },
        })
        .catch(() => ({ data: [] }))
      city = locs?.[0]?.address?.city ?? null
      province = locs?.[0]?.address?.province ?? null
    }

    const data = dropshipPreparingEmailData({
      order,
      maker_name: makerName,
      maker_city: city,
      maker_province: province,
      carrier,
      awb,
      tracking_url: trackingUrl,
    })

    let template: any = DROPSHIP_PREPARING_TEMPLATE
    try {
      const svc: any = container.resolve(EMAIL_TEMPLATES_MODULE)
      const row = await svc.getTemplateByKey(DROPSHIP_PREPARING_TEMPLATE_KEY)
      if (row?.html_content && row?.subject) template = row
    } catch {
      // No admin row: the built-in copy above is the template.
    }
    const subject = Handlebars.compile(template.subject)(data)
    const html = Handlebars.compile(template.html_content)(data)

    if (opts.dryRun) return { sent: false, to: order.email, awb, subject, reason: "dry run" }

    const notifications = container.resolve(Modules.NOTIFICATION) as INotificationModuleService
    await notifications.createNotifications({
      to: order.email,
      channel: "email",
      template: DROPSHIP_PREPARING_TEMPLATE_KEY,
      idempotency_key: `dropship-preparing:${order.id}:${awb}`,
      data: {
        ...data,
        _template_subject: subject,
        _template_html_content: html,
        _template_from: template.from || DROPSHIP_PREPARING_TEMPLATE.from,
        _template_processed: true,
      },
    } as any)
    logger?.info?.(`[dropship-buyer-email] order ${order.id}: told ${order.email} (${makerName}, ${awb})`)
    return { sent: true, to: order.email, awb, subject }
  } catch (e: any) {
    logger?.warn?.(`[dropship-buyer-email] order ${orderId}: could not email the buyer: ${e?.message || e}`)
    return { sent: false, reason: e?.message || String(e) }
  }
}
