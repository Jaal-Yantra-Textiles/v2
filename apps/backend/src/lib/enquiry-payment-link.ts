import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { convertDraftOrderWorkflow, createOrderWorkflow } from "@medusajs/medusa/core-flows"

import {
  QUOTE_PAYMENT_ORDER_KEY,
  QUOTE_PAYMENT_SENT_KEY,
  type QuoteSummary,
} from "../modules/partner-quote/lib/enquiry"
import { DEPOSIT_CREDIT_REFERENCE } from "../modules/partner-quote/lib/buying-request"
import { buildEnquiryView, retrieveEnquiryRow } from "../modules/partner-quote/lib/enquiry-view"
import { formatMoneyFor, readAmount } from "../workflows/email/workflows/order-confirmation-email-lib"
import { sendOrderPaymentLink } from "./payments/order-payment-link"

/**
 * #2856 — the producer accepted a quote from a supplier with NO shop of their
 * own, so there is no checkout to send them to (see the accept route). Admin
 * sends a payment link instead:
 *
 *   1. the accepted cart becomes an order (draft → converted), on the SAME
 *      sales channel, with the SAME quoted prices and the quoted freight;
 *   2. `sendOrderPaymentLink` emails the producer the storefront's
 *      `/payment-collection/:id` page, the path staff-built orders already use.
 *
 * `preview` writes nothing: no order, no collection, no email.
 *
 * Re-running after a send reuses the order (stamped on the cart), so a second
 * click re-sends the link for the same order rather than making another.
 */

const ADDRESS_FIELDS = [
  "first_name",
  "last_name",
  "company",
  "address_1",
  "address_2",
  "city",
  "province",
  "postal_code",
  "country_code",
  "phone",
] as const

const cleanAddress = (addr: Record<string, any> | null | undefined) => {
  if (!addr) return undefined
  const out: Record<string, any> = {}
  for (const f of ADDRESS_FIELDS) if (addr[f] != null) out[f] = addr[f]
  return Object.keys(out).length ? out : undefined
}

/**
 * PURE: the order lines and shipping lines that reproduce a quote cart.
 *
 * Prices are copied, never re-priced: `unit_price` AND `is_tax_inclusive` must
 * both be set, or `createOrderWorkflow` re-reads the variant's catalogue price
 * and the producer is charged something other than the quote.
 */
export function orderInputFromQuoteCart(cart: any) {
  const items = ((cart?.items ?? []) as any[]).map((li) => ({
    title: li.title,
    quantity: Number(li.quantity),
    unit_price: Number(li.unit_price),
    is_tax_inclusive: Boolean(li.is_tax_inclusive),
    ...(li.variant_id ? { variant_id: li.variant_id } : {}),
    ...(li.thumbnail ? { thumbnail: li.thumbnail } : {}),
    metadata: { ...(li.metadata ?? {}), source_cart_line_item_id: li.id },
  }))
  const shipping_methods = ((cart?.shipping_methods ?? []) as any[]).map((m) => ({
    name: m.name,
    amount: Number(m.amount),
    is_tax_inclusive: Boolean(m.is_tax_inclusive),
    ...(m.shipping_option_id ? { shipping_option_id: m.shipping_option_id } : {}),
    data: m.data ?? {},
  }))
  return { items, shipping_methods }
}

/** PURE: which accepted quote admin is paying for, or why none. */
export function pickPayableQuote(
  quotes: QuoteSummary[],
  quoteId?: string | null
): { quote: QuoteSummary } | { problem: string } {
  const accepted = quotes.filter(
    (q) => q.accepted_cart_id && (!quoteId || q.id === quoteId)
  )
  if (!accepted.length) {
    return { problem: "This buying request has no accepted quote to send a payment link for." }
  }
  if (accepted.length > 1) {
    return { problem: "More than one quote is accepted; name the quote_id to send a link for." }
  }
  const quote = accepted[0]
  if (quote.payment?.via === "storefront") {
    return {
      problem: "This supplier has their own shop; the producer pays there, so no JYT link is needed.",
    }
  }
  return { quote }
}

export type EnquiryPaymentLinkResult = {
  preview: boolean
  sent: boolean
  quote_id: string
  cart_id: string
  order_id: string | null
  /** True when this call made the order (false on a re-send or in preview). */
  created_order: boolean
  to: string | null
  amount_due: string | null
  pay_url: string | null
}

const CART_FIELDS = [
  "id",
  "email",
  "customer_id",
  "region_id",
  "currency_code",
  "sales_channel_id",
  "completed_at",
  "metadata",
  "total",
  "shipping_address.*",
  "billing_address.*",
  "items.id",
  "items.title",
  "items.quantity",
  "items.unit_price",
  "items.is_tax_inclusive",
  "items.variant_id",
  "items.thumbnail",
  "items.metadata",
  "shipping_methods.name",
  "shipping_methods.amount",
  "shipping_methods.is_tax_inclusive",
  "shipping_methods.shipping_option_id",
  "shipping_methods.data",
  "credit_lines.reference",
]

export async function sendEnquiryPaymentLink(
  scope: any,
  input: { enquiry_id: string; quote_id?: string | null; preview: boolean }
): Promise<EnquiryPaymentLinkResult> {
  const logger: any = scope.resolve(ContainerRegistrationKeys.LOGGER)
  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)

  const row = await retrieveEnquiryRow(scope, input.enquiry_id)
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Buying request not found")
  const view = await buildEnquiryView(scope, row, "admin")
  const picked = pickPayableQuote(view.quotes, input.quote_id)
  if ("problem" in picked) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, picked.problem)
  const quote = picked.quote
  const cartId = quote.accepted_cart_id as string

  const { data: carts } = await query.graph({
    entity: "cart",
    fields: CART_FIELDS,
    filters: { id: cartId },
  })
  const cart: any = carts?.[0]
  if (!cart) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Cart ${cartId} not found`)

  const meta = (cart.metadata ?? {}) as Record<string, unknown>
  let orderId = typeof meta[QUOTE_PAYMENT_ORDER_KEY] === "string" ? (meta[QUOTE_PAYMENT_ORDER_KEY] as string) : null

  if (!orderId && cart.completed_at) {
    // Checked out some other way — never make a second order for it.
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Cart ${cartId} is already completed; the producer has an order for this quote.`
    )
  }

  if (!orderId && input.preview) {
    const total = readAmount(cart.total)
    return {
      preview: true,
      sent: false,
      quote_id: quote.id,
      cart_id: cartId,
      order_id: null,
      created_order: false,
      to: cart.email ?? null,
      amount_due: total === null ? null : formatMoneyFor(cart.currency_code)(total),
      pay_url: null,
    }
  }

  // This order is made without the cart's credit lines, so a deposit taken off
  // the cart (#2984) would be charged a second time.
  if (!orderId && ((cart.credit_lines ?? []) as any[]).some((l) => l?.reference === DEPOSIT_CREDIT_REFERENCE)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "The buyer's deposit is already taken off this quote. They pay it from their quote link, or refund the deposit first."
    )
  }

  let created = false
  if (!orderId) {
    if (!cart.email) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Cart ${cartId} has no email to send the link to.`)
    }
    const { items, shipping_methods } = orderInputFromQuoteCart(cart)
    if (!items.length) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `Cart ${cartId} has no lines.`)
    }
    const { result: order }: any = await createOrderWorkflow(scope).run({
      input: {
        is_draft_order: true,
        status: "draft",
        // The payment-link email is the producer's message; no order-placed mail on top.
        no_notification: true,
        region_id: cart.region_id,
        currency_code: cart.currency_code,
        // The supplier's channel, exactly where their own checkout would have put it.
        sales_channel_id: cart.sales_channel_id ?? undefined,
        customer_id: cart.customer_id ?? undefined,
        email: cart.email,
        shipping_address: cleanAddress(cart.shipping_address),
        billing_address: cleanAddress(cart.billing_address),
        items,
        shipping_methods,
        metadata: {
          ...meta,
          source: "enquiry-payment-link",
          source_cart_id: cart.id,
          enquiry_id: row.id,
          quote_id: quote.id,
        },
      } as any,
    })
    await convertDraftOrderWorkflow(scope).run({ input: { id: order.id } })
    orderId = order.id as string
    created = true

    /**
     * Stamp the cart: the order id (so a re-send reuses it) and `completed_at`
     * (so abandoned-cart recovery never mails the producer a checkout link
     * for a cart that is now an order).
     */
    await scope
      .resolve(Modules.CART)
      .updateCarts(cart.id, {
        completed_at: new Date(),
        metadata: { ...meta, [QUOTE_PAYMENT_ORDER_KEY]: orderId, converted_order_id: orderId },
      })
      .catch((e: any) =>
        logger.error(
          `[enquiry-payment-link] order ${orderId} made but cart ${cart.id} NOT stamped: ${e?.message}. A re-send would make a second order.`
        )
      )
  }

  const sent = await sendOrderPaymentLink(scope, { order_id: orderId as string, preview: input.preview })

  if (!input.preview && sent.sent) {
    const { data: fresh } = await query.graph({ entity: "cart", fields: ["id", "metadata"], filters: { id: cart.id } })
    await scope
      .resolve(Modules.CART)
      .updateCarts(cart.id, {
        metadata: { ...((fresh?.[0] as any)?.metadata ?? {}), [QUOTE_PAYMENT_SENT_KEY]: new Date().toISOString() },
      })
      .catch((e: any) => logger.warn(`[enquiry-payment-link] sent-at stamp failed on ${cart.id}: ${e?.message}`))
  }

  return {
    preview: input.preview,
    sent: sent.sent,
    quote_id: quote.id,
    cart_id: cartId,
    order_id: orderId,
    created_order: created,
    to: sent.to,
    amount_due: sent.amount_due,
    pay_url: sent.pay_url,
  }
}
