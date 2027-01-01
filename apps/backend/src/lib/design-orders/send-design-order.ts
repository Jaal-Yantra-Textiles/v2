import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { hasLinkedSaleOrderForDesignOrder } from "../../api/admin/designs/orders/linked-sale-order"
import { isCancelled, isConverted } from "../../api/admin/designs/orders/mutate-design-order"
import designLineItemLink from "../../links/design-line-item-link"
import { EMAIL_TEMPLATES_MODULE } from "../../modules/email_templates"
import { PAYMENT_SCHEDULE_MODULE } from "../../modules/payment_schedule"
import {
  deliverDesignOrderEmail,
  emailDeposit,
  emailLineItems,
  emailPieceCount,
  type DesignOrderEmailDelivery,
} from "../../workflows/designs/deliver-design-order-email"
import { resolveCartCheckoutLink } from "../carts/resolve-cart-link"
import { createPayuLinkForCart } from "../payments/payu-cart-link"
import { checkoutHoldsMoney, withDesignOrderEditLock } from "./checkout-after-edit"
import {
  readBuyerSends,
  RESEND_GUARD_MS,
  SENDS_METADATA_KEY,
  withBuyerSend,
  type BuyerSend,
} from "./send-buyer-sends"

/**
 * "Send this design order to the customer" — a staff action on its own.
 *
 * The buyer's email with the lines, the total, what is due now and the link to
 * pay was only ever sent as a side effect: at creation, or with `notify: true`
 * on an amend or a reprice. Staff who wanted to send it again (the buyer lost
 * it, a customer was attached later) had no door.
 *
 * This sends the SAME email through the SAME sender
 * (`deliverDesignOrderEmail`, template `design-order-created`) — no new
 * wording. What is new is only the rules around it, below.
 */

export type SendRefusal =
  | "no_cart"
  | "cart_completed"
  | "cancelled"
  | "no_buyer"
  | "to_email_mismatch"
  | "deposit_paid"
  | "payment_received"
  | "sent_recently"

export type SendDecision =
  | { ok: true; to: string }
  | { ok: false; reason: SendRefusal; status: number; message: string }

const clean = (v: unknown): string => (typeof v === "string" ? v.trim() : "")

/**
 * PURE: may this design order be sent to its buyer now, and to whom?
 *
 * Refuses, in plain words:
 * - a CONVERTED order — the order is the live thing; its own tools send its
 *   invoice and payment link.
 * - a CANCELLED one — its link is dead.
 * - an order with NO buyer email — there is nobody to send it to.
 * - a `to_email` that is not the attached buyer's — a buyer's order, prices
 *   and pay link are never sent to an address typed in by hand.
 * - a PAID deposit — this email asks for the deposit; the balance has its own
 *   tools once the order is converted.
 * - a checkout already HOLDING a payment — the money has arrived.
 * - a second send within two minutes — a double click.
 */
export function decideSend(input: {
  cart: { email?: string | null; completed_at?: unknown; metadata?: any } | null | undefined
  hasLinkedOrder?: boolean
  toEmail?: unknown
  depositStatus?: string | null
  checkoutHoldsMoney?: boolean
  now: Date
}): SendDecision {
  const { cart } = input
  const no = (reason: SendRefusal, status: number, message: string): SendDecision => ({
    ok: false,
    reason,
    status,
    message,
  })

  if (!cart) return no("no_cart", 404, "This design order has no cart.")
  if (isConverted({ cart: cart as any, hasLinkedOrder: input.hasLinkedOrder })) {
    return no(
      "cart_completed",
      409,
      "This design order has already been converted to an order. Send the order's invoice (send_order_invoice) or its payment link (send_order_payment_link) instead."
    )
  }
  if (isCancelled(cart)) {
    return no(
      "cancelled",
      409,
      "This design order is cancelled, so its checkout link no longer works. Create a new design order to send."
    )
  }

  const buyer = clean(cart.email)
  if (!buyer) {
    return no(
      "no_buyer",
      409,
      "No customer is attached to this design order, so there is nobody to send it to. Attach the customer first (attach_design_order_customer)."
    )
  }
  const asked = clean(input.toEmail)
  if (asked && asked.toLowerCase() !== buyer.toLowerCase()) {
    return no(
      "to_email_mismatch",
      400,
      "to_email is not the email of the customer attached to this design order. An order is only sent to its own buyer; attach the right customer to change who that is."
    )
  }

  if (input.depositStatus && input.depositStatus !== "pending") {
    return no(
      "deposit_paid",
      409,
      "The deposit on this design order is already paid, and this email asks for the deposit. Convert the order (convert_design_order) and ask for the balance with request_order_balance."
    )
  }
  if (input.checkoutHoldsMoney) {
    return no(
      "payment_received",
      409,
      "The buyer's checkout already holds a payment for this design order, so there is nothing to ask for. Check the payment instead of sending the link again."
    )
  }

  const last = readBuyerSends(cart.metadata).slice(-1)[0]
  const lastAt = last ? new Date(last.at).getTime() : NaN
  if (Number.isFinite(lastAt) && input.now.getTime() - lastAt < RESEND_GUARD_MS) {
    return no(
      "sent_recently",
      429,
      `This design order was sent to ${last.to} less than two minutes ago. Wait a moment before sending it again.`
    )
  }

  return { ok: true, to: buyer }
}

export type SendDesignOrderResult =
  | { ok: false; status: number; reason: string; message: string }
  | {
      ok: true
      preview: boolean
      cart_id: string
      to: string
      /** The template's subject line, as stored. */
      subject: string | null
      currency_code: string
      items: ReturnType<typeof emailLineItems>
      piece_count: number | null
      tax_total: number
      total: number
      /** Null for pay-in-full. */
      deposit: ReturnType<typeof emailDeposit>["deposit"]
      /** What the email asks for now: the deposit, else the total. */
      due_now: number
      checkout_url: string | null
      checkout_url_reason: string | null
      payment_link: string | null
      payment_link_reason: string | null
      /** Null on a preview: nothing was sent. */
      email: DesignOrderEmailDelivery | null
      /** Sends recorded on this order, oldest first. */
      sends: BuyerSend[]
    }

/**
 * Preview, or send, a design order to its buyer.
 *
 * A preview reads only: no PayU link is made, nothing is mailed, nothing is
 * stamped. A send runs under the design order's edit lock (so two clicks cannot both pass
 * the two-minute guard), mints the payment link that fits the cart (PayU for
 * INR; none for any other currency — the checkout link carries the payment),
 * mails the buyer and records who sent it on the cart.
 */
export async function sendDesignOrderToBuyer(
  container: MedusaContainer,
  input: { lineItemId: string; preview?: boolean; toEmail?: unknown; actorId?: string | null }
): Promise<SendDesignOrderResult> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const cartService: any = container.resolve(Modules.CART)

  const { data: linkRows } = await query.graph({
    entity: designLineItemLink.entryPoint,
    filters: { line_item_id: input.lineItemId },
    fields: ["design_id", "line_item_id"],
  })
  const [line] = linkRows?.length
    ? await cartService.listLineItems({ id: input.lineItemId }, { select: ["id", "cart_id"] })
    : []
  if (!line?.cart_id) {
    return { ok: false, status: 404, reason: "no_cart", message: "Design order not found." }
  }
  const cartId: string = line.cart_id

  const run = async (): Promise<SendDesignOrderResult> => {
    const { data } = await query.graph({
      entity: "cart",
      fields: [
        "id",
        "email",
        "currency_code",
        "completed_at",
        "metadata",
        "total",
        "tax_total",
        "items.id",
        "items.title",
        "items.thumbnail",
        "items.quantity",
        "items.unit_price",
        "items.metadata",
        "payment_collection.id",
        "payment_collection.payments.id",
        "payment_collection.payment_sessions.id",
        "payment_collection.payment_sessions.status",
      ],
      filters: { id: cartId },
    })
    const cart = data?.[0] ?? null
    const schedule = cart
      ? await (container.resolve(PAYMENT_SCHEDULE_MODULE) as any).findByCartId(cartId)
      : null

    const decision = decideSend({
      cart,
      hasLinkedOrder: await hasLinkedSaleOrderForDesignOrder(
        container,
        query,
        input.lineItemId,
        linkRows[0].design_id
      ),
      toEmail: input.toEmail,
      depositStatus: schedule?.deposit_status ?? null,
      checkoutHoldsMoney: checkoutHoldsMoney(cart?.payment_collection),
      now: new Date(),
    })
    if (!decision.ok) {
      return {
        ok: false,
        status: decision.status,
        reason: decision.reason,
        message: decision.message,
      }
    }

    const total = Number(cart.total)
    const currency = String(cart.currency_code ?? "").toLowerCase()
    const planned = emailDeposit({ schedule, total, currencyCode: currency })
    if (planned.refused) {
      return {
        ok: false,
        status: 409,
        reason: "deposit_not_chargeable",
        message: `This order's deposit cannot be charged as set (${planned.refused}), so the email would quote the wrong amount. Fix the deposit first (set_design_order_deposit).`,
      }
    }

    const { link } = await resolveCartCheckoutLink(container, cartId)
    const [template] = await (container.resolve(EMAIL_TEMPLATES_MODULE) as any)
      .listEmailTemplates({ template_key: "design-order-created", is_active: true })
      .catch(() => [])

    const base = {
      ok: true as const,
      cart_id: cartId,
      to: decision.to,
      subject: template?.subject ?? null,
      currency_code: currency,
      items: emailLineItems(cart.items),
      piece_count: emailPieceCount(cart.items),
      tax_total: Number(cart.tax_total ?? 0),
      total,
      deposit: planned.deposit,
      due_now: planned.deposit ? planned.deposit.amount : total,
      checkout_url: link.url,
      checkout_url_reason: link.url ? null : link.reason,
    }

    if (input.preview) {
      return {
        ...base,
        preview: true,
        payment_link: null,
        payment_link_reason:
          currency === "inr"
            ? "A fresh PayU link for the amount due now is made when this is sent."
            : `PayU settles in INR and this order is in ${currency.toUpperCase()}; the buyer pays through the checkout link.`,
        email: null,
        sends: readBuyerSends(cart.metadata),
      }
    }

    const payu = await createPayuLinkForCart(container, cartId, {
      description: `Design order ${cartId}`,
    })
    const email = await deliverDesignOrderEmail(container, {
      cart,
      checkoutUrl: link.url,
      paymentLink: payu.payment_link,
      paymentLinkExpiresLabel: payu.expires_label ?? null,
      paymentQrKind: payu.qr_kind ?? null,
    })

    // Only a send that really went is recorded — and only that arms the guard.
    let sends = readBuyerSends(cart.metadata)
    if (email.sent) {
      sends = withBuyerSend(cart.metadata, {
        at: new Date().toISOString(),
        by: input.actorId ?? null,
        to: decision.to,
      })
      await cartService.updateCarts(cartId, {
        metadata: { ...(cart.metadata ?? {}), [SENDS_METADATA_KEY]: sends },
      })
      ;(container.resolve(ContainerRegistrationKeys.LOGGER) as any)?.info?.(
        `[design-order] cart ${cartId} sent to its buyer by ${input.actorId ?? "unknown"}`
      )
    }

    return {
      ...base,
      preview: false,
      payment_link: payu.payment_link,
      payment_link_reason: payu.reason,
      email,
      sends,
    }
  }

  return input.preview ? run() : withDesignOrderEditLock(container, cartId, run)
}
