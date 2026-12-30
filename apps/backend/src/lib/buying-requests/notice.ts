import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import * as Handlebars from "handlebars"

import { UPDATES_FROM_EMAIL } from "../email-senders"
import { formatMoneyFor } from "../../workflows/email/workflows/order-confirmation-email-lib"
import { EMAIL_TEMPLATES_MODULE } from "../../modules/email_templates"
import type { RefundReason } from "../../modules/partner-quote/lib/buying-request"

/**
 * What the buyer and JYT staff are told about a request from a shop (#2984).
 * The partner is told by `notifySuppliersOfEnquiry`, like any supplier.
 *
 * Nothing here throws: a failed email must not undo a payment or a refund.
 * Every message has an idempotency key, so telling twice sends once.
 */

export const wrapEmail = (body: string, footer = "Jaal Yantra Textiles") =>
  `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#18181b;font-size:14px;line-height:1.6">${body}<p style="font-size:12px;color:#a1a1aa;margin-top:24px">${footer}</p></div>`

const wrap = (body: string) => wrapEmail(body, "Sent for {{shop_name}} by Jaal Yantra Textiles")

export const REQUEST_RECEIVED_TEMPLATE = {
  template_key: "buying-request-received",
  subject: "{{shop_name}} has your request",
  html_content: wrap(
    `<p>Hi {{name}},</p><p>We received your {{amount}} deposit and sent your request to {{shop_name}}:</p><p><strong>{{title}}</strong></p><p>Their quote will come to this email address. If you buy, the {{amount}} comes off your order. If you do not buy, we return it in full: on {{refund_by}} if nobody has sent you a quote, or when the quote runs out. You do not need to ask.</p>`
  ),
}

/** We asked for the refund and nobody has confirmed it: never says that the money is back. */
export const DEPOSIT_REFUND_REQUESTED_TEMPLATE = {
  template_key: "buying-request-deposit-refund-requested",
  subject: "We are returning your {{amount}} deposit",
  html_content: wrap(
    `<p>Hi {{name}},</p><p>{{reason}}</p><p>We asked the payment company to return your {{amount}} deposit to the card or account you paid with. You get another email from us once they confirm it.</p><p>Request: {{title}}</p>`
  ),
}

export const DEPOSIT_REFUNDED_TEMPLATE = {
  template_key: "buying-request-deposit-refunded",
  subject: "Your {{amount}} deposit was returned",
  html_content: wrap(
    `<p>Hi {{name}},</p><p>{{reason}}</p><p>We have returned your {{amount}} deposit to the card or account you paid with. Banks usually show it within 5 to 7 working days.</p><p>Request: {{title}}</p>`
  ),
}

const REFUND_REASONS: Record<RefundReason, string> = {
  declined: "{{shop_name}} could not take your request this time.",
  no_quote: "Nobody sent you a quote for your request in time.",
  quote_expired: "The quote for your request ran out before you ordered.",
  quote_withdrawn: "{{shop_name}} took back the quote for your request.",
  closed: "Your request was closed.",
  replaced: "You sent a newer request, so this deposit was not needed.",
  order_cancelled: "The order your deposit was used on was cancelled.",
  not_creditable: "Your deposit could not be taken off this order, so we are returning it instead.",
  staff: "We are returning the deposit on your request.",
}

/** True when it was handed to the email provider. */
export async function sendTemplate(
  container: MedusaContainer,
  template: { template_key: string; subject: string; html_content: string },
  to: string | null | undefined,
  data: Record<string, unknown>,
  idempotency_key: string
): Promise<boolean> {
  if (!to) return false
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    let t: any = { ...template, from: UPDATES_FROM_EMAIL }
    try {
      const row = await (container.resolve(EMAIL_TEMPLATES_MODULE) as any).getTemplateByKey(template.template_key)
      if (row?.html_content && row?.subject) t = row
    } catch {
      // No admin row: the built-in copy is the template.
    }
    await (container.resolve(Modules.NOTIFICATION) as any).createNotifications({
      to,
      channel: "email",
      template: template.template_key,
      idempotency_key,
      data: {
        ...data,
        // A subject is plain text: `&amp;` would be shown as typed.
        _template_subject: Handlebars.compile(t.subject, { noEscape: true })(data).replace(/[\r\n]+/g, " "),
        _template_html_content: Handlebars.compile(t.html_content)(data),
        _template_from: t.from || UPDATES_FROM_EMAIL,
        _template_processed: true,
      },
    })
    return true
  } catch (e: any) {
    logger.warn(`[buying-request] ${template.template_key} not sent (${idempotency_key}): ${e?.message ?? e}`)
    return false
  }
}

export async function tellRequestStaff(
  container: MedusaContainer,
  title: string,
  description: string,
  idempotency_key?: string
) {
  try {
    await (container.resolve(Modules.NOTIFICATION) as any).createNotifications([
      {
        to: "",
        channel: "feed",
        template: "admin-ui",
        data: { title, description },
        ...(idempotency_key ? { idempotency_key } : {}),
      },
    ])
  } catch (e: any) {
    ;(container.resolve(ContainerRegistrationKeys.LOGGER) as any).warn(
      `[buying-request] admin feed post failed: ${e?.message ?? e}`
    )
  }
}

export async function shopName(container: MedusaContainer, partnerId: string): Promise<string> {
  if (!partnerId) return "the shop"
  const { data } = await (container.resolve(ContainerRegistrationKeys.QUERY) as any)
    .graph({ entity: "partners", fields: ["id", "name"], filters: { id: partnerId } })
    .catch(() => ({ data: [] }))
  return data?.[0]?.name ?? "the shop"
}

const base = async (container: MedusaContainer, deposit: any, enquiry: any) => ({
  name: enquiry.for_customer_name || "there",
  shop_name: await shopName(container, deposit.partner_id),
  title: enquiry.title,
  amount: formatMoneyFor(deposit.currency_code)(Number(deposit.amount)),
})

export async function tellBuyerReceived(container: MedusaContainer, deposit: any, enquiry: any) {
  await sendTemplate(
    container,
    REQUEST_RECEIVED_TEMPLATE,
    enquiry.for_customer_email,
    {
      ...(await base(container, deposit, enquiry)),
      refund_by: new Date(deposit.refund_due_at).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Kolkata",
      }),
    },
    `buying-request-received:${deposit.id}`
  )
}

const tellBuyerOfRefund =
  (template: { template_key: string; subject: string; html_content: string }, key: string) =>
  async (container: MedusaContainer, deposit: any, enquiry: any, reason: RefundReason, paymentId: string) => {
    const data = await base(container, deposit, enquiry)
    await sendTemplate(
      container,
      template,
      enquiry.for_customer_email,
      { ...data, reason: REFUND_REASONS[reason].replace("{{shop_name}}", data.shop_name) },
      `${key}:${paymentId}`
    )
  }

export const tellBuyerRefundRequested = tellBuyerOfRefund(DEPOSIT_REFUND_REQUESTED_TEMPLATE, "buying-request-refund-requested")
export const tellBuyerRefunded = tellBuyerOfRefund(DEPOSIT_REFUNDED_TEMPLATE, "buying-request-refunded")
