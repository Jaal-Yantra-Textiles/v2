import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import { formatMoneyFor } from "../../workflows/email/workflows/order-confirmation-email-lib"
import { sendTemplate, tellRequestStaff, wrapEmail } from "../buying-requests/notice"
import { supplierRecipients } from "../enquiry-supplier-notice"
import { createPartnerNotification } from "../notifications/create-partner-notification"
import { ORDER_DESK_EMAIL } from "../order-approval/order-approval"
import type { AskBasis, Figure } from "./figures"

/**
 * Who hears what about a buyer's own price (#2984): staff hear everything, the
 * buyer hears our answer, and the shop hears only JYT asking for a better
 * price, in words that are the same whether or not a buyer ever asked.
 */

export const figureText = (f: { amount: unknown; basis: AskBasis | string }, currency: string): string =>
  `${formatMoneyFor(currency)(Number(f.amount))} ${f.basis === "piece" ? "a piece" : "for everything"}`

const STAFF_TEMPLATE = {
  template_key: "price-ask-staff",
  subject: "{{who}} asks for a different price",
  html_content: wrapEmail(
    `<p><strong>{{who}}</strong> asks for <strong>{{figure}}</strong>.</p>{{#if note}}<p style="white-space:pre-line">{{note}}</p>{{/if}}{{#if unproven}}<p><strong>Check with the buyer before you answer.</strong> There was an earlier price request, and this one came from another browser. Anyone with the quote link can send one.</p>{{/if}}<p>Only JYT sees this. Do not forward it to the shop.</p><p><a href="{{url}}">Open it in admin</a></p>`
  ),
}

const REPLY_TEMPLATE = {
  template_key: "price-ask-reply",
  subject: "{{#if declined}}About the price you asked for{{else}}Your quote has a new price{{/if}}",
  html_content: wrapEmail(
    `<p>Hi {{name}},</p>{{#if declined}}<p>We looked at the price you asked for ({{figure}}). We cannot offer it this time.</p>{{else}}<p>We changed your quote after you asked for {{figure}}. Open the link in your quote email to see it.</p>{{/if}}{{#if note}}<p style="white-space:pre-line">{{note}}</p>{{/if}}{{#if until}}<p>Your quote is open until {{until}}.</p>{{/if}}`
  ),
}

export async function tellStaffOfAsk(
  container: MedusaContainer,
  ask: any,
  about: { where: "quote" | "request"; who: string; path: string }
) {
  const figure = figureText(ask, ask.currency_code)
  // Bells are printed to the server log as they are sent, so this one names no figure.
  await tellRequestStaff(
    container,
    `${about.who} asks for a different price`,
    `Open ${about.where === "quote" ? "their quote" : "their buying request"} to see the price and answer. Only JYT sees this.`,
    `price-ask:${ask.id}`
  )
  const admin = (process.env.MEDUSA_ADMIN_BACKEND_URL || process.env.BACKEND_URL || "").replace(/\/+$/, "")
  await sendTemplate(
    container,
    STAFF_TEMPLATE,
    process.env.ADMIN_NOTIFY_EMAIL || ORDER_DESK_EMAIL,
    { who: about.who, figure, note: ask.note ?? null, unproven: ask.is_unproven === true, url: `${admin}/app${about.path}` },
    `price-ask-staff:${ask.id}`
  )
}

/**
 * Tell the buyer our answer. False when it was not sent, because there is no
 * address or because the address is the shop's own: a shop that made a quote
 * out to itself must not get a buyer's figures by email.
 */
export async function tellBuyerAnswer(
  container: MedusaContainer,
  ask: any,
  to: { email: string | null | undefined; name: string | null; partner_id: string | null; until: Date | string | null },
  outcome: "revised" | "declined"
): Promise<boolean> {
  const email = String(to.email ?? "").trim().toLowerCase()
  if (!email) return false
  if (to.partner_id && (await partnerContacts(container, to.partner_id)).all.includes(email)) return false
  return sendTemplate(
    container,
    REPLY_TEMPLATE,
    email,
    {
      name: to.name || "there",
      declined: outcome === "declined",
      figure: figureText(ask, ask.currency_code),
      note: ask.reply_note ?? null,
      until: to.until
        ? new Date(to.until).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })
        : null,
    },
    `price-ask-reply:${ask.id}:${outcome}`
  )
}

async function partnerContacts(container: MedusaContainer, partnerId: string) {
  const { data } = await (container.resolve(ContainerRegistrationKeys.QUERY) as any).graph({
    entity: "partners",
    fields: ["id", "name", "admins.email", "admins.first_name", "admins.role", "admins.is_active"],
    filters: { id: partnerId },
  })
  const admins = data?.[0]?.admins ?? []
  return {
    ...supplierRecipients(admins),
    all: (admins as any[]).map((a) => String(a?.email ?? "").trim().toLowerCase()).filter(Boolean),
  }
}

/** PURE — exactly what the shop reads. `figure` is JYT's own, typed by staff, or null. */
export function betterPriceText(quote: any, figure: Figure | null) {
  const who = quote.recipient_company || quote.recipient_name || "a buyer"
  return {
    title: "JYT asks for a better price",
    body:
      `Can you offer a lower price on your quote for ${who}? ` +
      (figure ? `JYT suggests ${figureText(figure, quote.currency_code)}. ` : "") +
      "If you can, send a new quote. If not, you do not need to do anything.",
  }
}

const SHOP_TEMPLATE = {
  template_key: "partner-better-price",
  subject: "{{title}}",
  html_content: wrapEmail(`<p>Hi {{name}},</p><p>{{body}}</p><p><a href="{{url}}">Open the quote</a></p>`),
}

export async function askShopForBetterPrice(container: MedusaContainer, quote: any, figure: Figure | null) {
  const text = betterPriceText(quote, figure)
  const path = `/orders/quotes/${quote.id}`
  // Nothing in this row may point at the buyer's ask, not even its id.
  const key = `better-price:${quote.id}:${Date.now()}`
  const bell = await createPartnerNotification(container, {
    partner_id: quote.partner_id,
    title: text.title,
    description: text.body,
    url: path,
    resource_type: "partner_quote",
    resource_id: quote.id,
    trigger_type: "quote.better_price",
    idempotency_key: key,
  })
  const { emails, first_name } = await partnerContacts(container, quote.partner_id)
  const portal = (process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com").replace(/\/+$/, "")
  let sent = 0
  for (const to of emails) {
    const ok = await sendTemplate(container, SHOP_TEMPLATE, to, { ...text, name: first_name || "there", url: `${portal}${path}` }, `${key}:${to}`)
    if (ok) sent++
  }
  return { bell, emails: sent }
}

export const askModule = (c: MedusaContainer): any => c.resolve(PARTNER_QUOTE_MODULE)
