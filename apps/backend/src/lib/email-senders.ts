/**
 * Sender addresses for the emails WE send (2026-12-09: the founder moved our
 * outgoing updates to the `updates.jaalyantra.com` subdomain).
 *
 * ⚠️ A sender must be on a domain VERIFIED with the email provider (Resend for
 * the `email` channel), or every send 403s — `jyt.com` did exactly that
 * (see seed-visual-flow-lifecycle-email-templates.ts). `UPDATES_FROM_EMAIL`
 * lets the deployment fall back without a code change.
 */
export const UPDATES_FROM_EMAIL =
  process.env.UPDATES_FROM_EMAIL || "updates@updates.jaalyantra.com"

/**
 * Where a reply to one of our emails goes. The updates subdomain has no inbox
 * (no MX), so without this a customer's reply bounced. Founder 2026-12-09:
 * hello@jaalyantra.com. `EMAIL_REPLY_TO` overrides it.
 */
export const DEFAULT_REPLY_TO = process.env.EMAIL_REPLY_TO || "hello@jaalyantra.com"

/** PURE — the reply-to for a send: the template's own, else the default. */
export function replyToFor(templateReplyTo?: string | null): string {
  return (templateReplyTo || "").trim() || DEFAULT_REPLY_TO
}

/**
 * The mailbox address our inbox sync reads for order mail: a mail rule files
 * everything sent to it into the folder that is synced every five minutes.
 * `INBOUND_ORDERS_EMAIL` overrides it.
 */
export const INBOUND_ORDERS_EMAIL =
  process.env.INBOUND_ORDERS_EMAIL || "orders-inventory-external@jaalyantra.com"

/**
 * PURE. The Reply-To of the order email to a partner, so that a reply reaches
 * the mailbox that is read and is saved on the order
 * (lib/partner-order-reply.ts). `PARTNER_ORDER_REPLY_TO` overrides it and may
 * carry the order number ("orders+{ref}@example.com").
 */
export function partnerOrderReplyTo(ref: string, env: Record<string, string | undefined> = process.env): string {
  const own = (env.PARTNER_ORDER_REPLY_TO || "").trim()
  return (own || env.INBOUND_ORDERS_EMAIL || INBOUND_ORDERS_EMAIL).replace("{ref}", String(ref).toLowerCase())
}
