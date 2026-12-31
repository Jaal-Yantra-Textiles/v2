import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { createOrderPaymentCollectionWorkflow } from "@medusajs/medusa/core-flows"

import { sendNotificationEmailWorkflow } from "../../workflows/email/workflows/send-notification-email"
import { formatMoneyFor, readAmount } from "../../workflows/email/workflows/order-confirmation-email-lib"
import { resolvePickupPoint, type PickupPoint } from "../../workflows/email/lib/pickup-point"
import { PAYMENT_SCHEDULE_MODULE } from "../../modules/payment_schedule"
import { paymentLinkOrigin } from "./payment-link-origin"
import { OPEN_COLLECTION, PAYMENT_LINK_KEY, withOrderLinkLock, type SentLink } from "./order-link-record"

/**
 * Email a buyer the link to pay what an order still owes.
 *
 * The staff-built path: a draft order (customer support, an in-person sale)
 * is converted to a real order with nothing paid, and the buyer then needs a
 * way to pay. Medusa's admin offers "Copy payment link" for an outstanding
 * amount; this does the same thing (one payment collection for exactly what
 * is owed, the storefront's `/payment-collection/:id` page) and emails it, so
 * staff never paste a link by hand.
 *
 * Not for deposit orders: those have a payment schedule and their own balance
 * link (`send_order_invoice` / `request_order_balance`). This refuses them.
 */
export const ORDER_PAYMENT_LINK_TEMPLATE = "order-payment-link"

/**
 * PURE: the storefront page a buyer opens to pay one collection. The id is the
 * credential (an unguessable ULID), so it must be a plain id.
 */
export const orderPaymentLinkUrl = (
  storefrontOrigin: string,
  countryCode: string | null | undefined,
  collectionId: string
): string => {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(collectionId)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Not a payment collection id")
  }
  const origin = storefrontOrigin.replace(/\/+$/, "")
  const cc = String(countryCode ?? "").trim().toLowerCase()
  return /^[a-z]{2}$/.test(cc)
    ? `${origin}/${cc}/payment-collection/${collectionId}`
    : `${origin}/payment-collection/${collectionId}`
}

/**
 * PURE: an open collection already asking for exactly this amount, so a second
 * send reuses the SAME link instead of minting a competing one.
 */
export const pickReusableCollection = (
  collections: Array<{ id: string; status?: string | null; amount?: unknown }> | null | undefined,
  outstanding: number
): { id: string } | null => {
  for (const c of collections || []) {
    const amount = readAmount(c?.amount)
    if (c?.id && OPEN_COLLECTION.has(String(c.status)) && amount !== null && Math.abs(amount - outstanding) < 0.005) {
      return { id: c.id }
    }
  }
  return null
}

export type SendOrderPaymentLinkResult = {
  sent: boolean
  preview: boolean
  to: string
  amount_due: string
  pay_url: string | null
  payment_collection_id: string | null
  /** true when this call created the collection (false = reused, or preview). */
  created_collection: boolean
  pickup: PickupPoint | null
}

export type SendOrderPaymentLinkInput = {
  order_id: string
  preview?: boolean
  /**
   * false: make (or reuse) the link but send no email, so a partner can
   * share it themselves (WhatsApp, SMS). Default true.
   */
  notify?: boolean
}

export const sendOrderPaymentLink = (container: MedusaContainer, input: SendOrderPaymentLinkInput) =>
  withOrderLinkLock(container, input.order_id, () => sendOrderPaymentLinkLocked(container, input))

/** The same, for a caller that already holds the order's link lock. */
export async function sendOrderPaymentLinkLocked(
  container: MedusaContainer,
  input: SendOrderPaymentLinkInput
): Promise<SendOrderPaymentLinkResult> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: [
      "id",
      "display_id",
      "email",
      "currency_code",
      /**
       * 🔴 `total` MUST be asked for alongside `summary`. Without a totals
       * field the summary comes back as STORED, and on a just-converted draft
       * that is the pre-tax figure: a ₹1,57,800 + 5% GST order asked the buyer
       * for ₹1,57,800 (measured locally, #2856). Asking for `total` makes the
       * order module recompute `pending_difference` with tax: ₹1,65,690.
       */
      "total",
      "summary",
      "items.title",
      "items.variant_title",
      "items.quantity",
      "shipping_address.first_name",
      "shipping_address.country_code",
      "billing_address.first_name",
      "shipping_methods.shipping_option_id",
      "payment_collections.id",
      "payment_collections.status",
      "payment_collections.amount",
    ],
    filters: { id: input.order_id },
  })
  const order = data?.[0]
  if (!order) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order ${input.order_id} not found`)
  }
  if (!order.email) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Order ${order.id} has no email to send the link to.`)
  }

  // Deposit orders have their own balance link; never mint a second one.
  try {
    const schedules: any = container.resolve(PAYMENT_SCHEDULE_MODULE)
    const schedule = await schedules?.findByOrderId?.(order.id)
    if (schedule) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Order ${order.id} has a deposit schedule; send its balance with send_order_invoice instead.`
      )
    }
  } catch (e: any) {
    if (e instanceof MedusaError) throw e
    // No schedule module / lookup failed: treat as no schedule.
  }

  const outstanding = readAmount(order.summary?.pending_difference)
  if (outstanding === null || outstanding <= 0) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Order ${order.id} has nothing left to pay.`
    )
  }

  const money = formatMoneyFor(order.currency_code)
  const pickup = await resolvePickupPoint(
    container,
    (order.shipping_methods || []).map((m: any) => m?.shipping_option_id)
  )
  const { origin, hosted } = paymentLinkOrigin()
  const country = hosted ? null : order.shipping_address?.country_code

  let collectionId = pickReusableCollection(order.payment_collections, outstanding)?.id ?? null
  let created = false
  if (!collectionId && !input.preview) {
    const { result }: any = await createOrderPaymentCollectionWorkflow(container).run({
      input: { order_id: order.id, amount: outstanding },
    })
    collectionId = (Array.isArray(result) ? result[0]?.id : result?.id) ?? null
    created = Boolean(collectionId)
    if (!collectionId) {
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "The payment collection was not created.")
    }
  }
  const payUrl = collectionId ? orderPaymentLinkUrl(origin, country, collectionId) : null

  const base = {
    to: order.email,
    amount_due: money(outstanding),
    pay_url: payUrl,
    payment_collection_id: collectionId,
    created_collection: created,
    pickup,
  }
  if (input.preview) return { ...base, sent: false, preview: true }

  // Remembered on the collection, so an order edit knows this link is out.
  const remember = async (link: Omit<SentLink, "amount" | "at">) => {
    const payments: any = container.resolve(Modules.PAYMENT)
    const c = await payments.retrievePaymentCollection(collectionId, { select: ["id", "metadata"] })
    const sent: SentLink = { amount: outstanding, at: new Date().toISOString(), ...link }
    await payments.updatePaymentCollections(collectionId, { metadata: { ...(c.metadata ?? {}), [PAYMENT_LINK_KEY]: sent } })
  }
  if (input.notify === false) {
    await remember({ emailed: false })
    return { ...base, sent: false, preview: false }
  }

  try {
    await sendNotificationEmailWorkflow(container).run({
      input: {
        to: order.email,
        template: ORDER_PAYMENT_LINK_TEMPLATE,
        data: {
          customer_first_name:
            order.shipping_address?.first_name || order.billing_address?.first_name || "there",
          order_display_id: order.display_id ? `#${order.display_id}` : order.id,
          // The order's own id: whose shop it is (their own wording).
          _order_id: order.id,
          amount_due: money(outstanding),
          pay_url: payUrl,
          items: (order.items || []).map((i: any) => ({
            title: i?.title || "Item",
            variant_title: i?.variant_title || null,
            quantity: i?.quantity ?? 1,
          })),
          pickup,
          current_year: String(new Date().getFullYear()),
        },
      } as any,
    })
  } catch (e: any) {
    await remember({ emailed: false, error: e?.message ?? String(e) })
    throw e
  }
  await remember({ emailed: true })
  return { ...base, sent: true, preview: false }
}
