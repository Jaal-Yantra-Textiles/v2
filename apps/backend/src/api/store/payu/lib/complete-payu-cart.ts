import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import { isPayuProviderId } from "../../../../lib/payments/is-payu-provider"

/**
 * THE one way a PayU checkout cart becomes an order.
 *
 * Three callers, one path:
 *  - POST /store/payu/complete      (the buyer came back from PayU)
 *  - POST /webhooks/payu/partner    (PayU told a partner's own account it was paid)
 *  - the reconcile-pending-payu-payments job (nobody told us; we asked PayU)
 *
 * It decides nothing about money. completeCartWorkflow authorizes the PayU
 * session, and the provider's authorizePayment asks PayU's verify_payment
 * with the session's own account and checks the amount (#2574). So a caller
 * that got here on a forged signal still places no unpaid order.
 *
 * Safe to run twice, or at the same time (PayU fires its webhook twice, and
 * the buyer may come back while it does): a completed cart returns its order
 * without running anything, and completeCartWorkflow takes a lock on the cart
 * and returns the existing order when one is already placed.
 *
 * It never refreshes the payment collection. Only the buyer's own return
 * does that (in the route), because refreshing drops the session a buyer may
 * still be paying on.
 */
export type PayuRedirectFields = {
  payu_status?: string
  mihpayid?: string
  txnid?: string
  hash?: string
  amount?: string
}

export type CompletePayuCartResult =
  | { kind: "order"; order_id: string; already_completed: boolean }
  | { kind: "not_authorized" }
  | { kind: "cart_not_found" }
  | { kind: "no_payu_session" }
  | { kind: "session_update_failed"; error: string }

export async function completePayuCart(
  scope: any,
  input: { cart_id: string; redirect?: PayuRedirectFields; source: string }
): Promise<CompletePayuCartResult> {
  const logger: any = scope.resolve(ContainerRegistrationKeys.LOGGER)
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { cart_id, redirect, source } = input

  const { data: carts } = await query.graph({
    entity: "cart",
    fields: [
      "id",
      "completed_at",
      "payment_collection.id",
      "payment_collection.amount",
      "payment_collection.payment_sessions.*",
    ],
    filters: { id: cart_id },
  })
  const cart = carts?.[0] as any
  if (!cart) return { kind: "cart_not_found" }

  if (cart.completed_at) {
    const orderId = await orderIdForCart(query, cart_id)
    if (orderId) {
      logger.info(`[PayU ${source}] cart ${cart_id} already placed as order ${orderId}`)
      return { kind: "order", order_id: orderId, already_completed: true }
    }
    // Completed with no order link found: let completeCartWorkflow answer.
  }

  const paymentSession = cart.payment_collection?.payment_sessions?.find((s: any) =>
    isPayuProviderId(s.provider_id)
  )
  if (!paymentSession) return { kind: "no_payu_session" }

  if (redirect) {
    const paymentModule = scope.resolve(Modules.PAYMENT) as any
    try {
      await paymentModule.updatePaymentSession({
        id: paymentSession.id,
        currency_code: paymentSession.currency_code,
        amount: paymentSession.amount,
        /**
         * 🔴 What the buyer's redirect says is recorded, never trusted (#2574).
         * The txnid stays the SESSION's own — a buyer-chosen txnid would let one
         * real payment be replayed onto another cart — and no "success" status
         * is stamped. authorizePayment asks PayU's verify_payment.
         */
        data: {
          ...(paymentSession.data || {}),
          payu_status: redirect.payu_status || "",
          payu_redirect_mihpayid: redirect.mihpayid || "",
          payu_redirect_txnid: redirect.txnid || "",
          payu_hash: redirect.hash || "",
          payu_amount: redirect.amount || "",
        },
      })
    } catch (e: any) {
      logger.error(`[PayU ${source}] Failed to update session: ${e.message}`)
      return { kind: "session_update_failed", error: e.message }
    }
  }

  // Throws on a failed completion; the caller decides what that means.
  const { result } = await completeCartWorkflow(scope).run({ input: { id: cart_id } })
  const orderId = (result as any)?.id
  if (orderId) {
    logger.info(`[PayU ${source}] cart ${cart_id} → order ${orderId}`)
    return { kind: "order", order_id: orderId, already_completed: false }
  }
  return { kind: "not_authorized" }
}

async function orderIdForCart(query: any, cartId: string): Promise<string | null> {
  try {
    const { data } = await query.graph({
      entity: "order_cart",
      fields: ["order_id"],
      filters: { cart_id: cartId },
    })
    return data?.[0]?.order_id ?? null
  } catch {
    return null
  }
}

/** The cart a payment session belongs to (core cart ↔ payment collection link). */
export async function cartIdForPaymentCollection(
  scope: any,
  paymentCollectionId: string | null | undefined
): Promise<string | null> {
  if (!paymentCollectionId) return null
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "cart_payment_collection",
    fields: ["cart_id"],
    filters: { payment_collection_id: paymentCollectionId },
  })
  return data?.[0]?.cart_id ?? null
}
