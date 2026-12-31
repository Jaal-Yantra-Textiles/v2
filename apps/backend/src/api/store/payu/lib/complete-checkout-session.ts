import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import { settleOrderSession } from "../../../../lib/payments/order-link-refresh"
import { isPayuProviderId } from "../../../../lib/payments/is-payu-provider"

/**
 * A PayU webhook for an ordinary CHECKOUT payment carries our payment session
 * id in `udf1` (the provider sets `udf1 = session_id` at initiate), not a cart
 * id. Until 2026-12-03 the webhook only knew link payments (`udf1` = cart id),
 * answered `cart_not_found`, and gave up.
 *
 * That made the webhook useless as a safety net for checkout: when the
 * buyer's redirect back also failed (a partner store's `/api/payu/success`
 * reached the backend without a publishable key), PayU captured ₹6,574.44 and
 * no order was ever made. Order #5024 had to be completed by hand.
 */
export const CHECKOUT_SESSION_PREFIX = "payses_"

/** The payment session id a webhook's `udf1` points at, or null for any other reference. */
export function checkoutSessionIdFromUdf1(udf1: unknown): string | null {
  const s = String(udf1 ?? "").trim()
  return s.startsWith(CHECKOUT_SESSION_PREFIX) && s.length > CHECKOUT_SESSION_PREFIX.length ? s : null
}

export type CheckoutSessionResult = {
  completed: boolean
  order_id: string | null
  reason: string
}

export type CheckoutSessionDeps = {
  /** Injected in tests; defaults to Medusa's completeCartWorkflow. */
  completeCart?: (scope: any, cartId: string) => Promise<{ order_id: string | null }>
}

const defaultCompleteCart = async (scope: any, cartId: string) => {
  const { result } = await completeCartWorkflow(scope).run({ input: { id: cartId } })
  return { order_id: (result as any)?.id ?? null }
}

/**
 * Find the cart behind a PayU checkout session and complete it.
 *
 * 🔑 Nothing in the webhook payload is trusted here. Completing the cart runs
 * the PayU provider's `authorizePayment`, which re-asks PayU's verify_payment
 * about the SESSION's own server-written txnid and refuses a short payment. A
 * forged webhook can therefore only make us re-check a real session; it can
 * never mark one paid. Idempotent: an already completed cart is a no-op.
 */
export async function completeCartForCheckoutSession(
  scope: any,
  sessionId: string,
  deps: CheckoutSessionDeps = {}
): Promise<CheckoutSessionResult> {
  const logger: any = scope.resolve(ContainerRegistrationKeys.LOGGER)
  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
  const payment: any = scope.resolve(Modules.PAYMENT)

  const [session] = await payment
    .listPaymentSessions({ id: sessionId }, { select: ["id", "provider_id", "payment_collection_id"] })
    .catch(() => [])
  if (!session) return { completed: false, order_id: null, reason: "session_not_found" }
  if (!isPayuProviderId(session.provider_id)) {
    return { completed: false, order_id: null, reason: "not_a_payu_session" }
  }

  // An undefined filter value is NO filter (it would return the first cart in
  // the table), so refuse before asking.
  const collectionId: string | undefined = session.payment_collection_id
  if (!collectionId) return { completed: false, order_id: null, reason: "no_payment_collection" }

  const { data: links } = await query
    .graph({
      entity: "cart_payment_collection",
      filters: { payment_collection_id: collectionId },
      fields: ["cart_id"],
    })
    .catch(() => ({ data: [] }))
  const cartId: string | undefined = links?.[0]?.cart_id
  if (!cartId) {
    // A payment link on an existing order: no cart, the money goes on the order.
    const settled = await settleOrderSession(scope, sessionId)
    return settled.kind === "settled"
      ? { completed: true, order_id: settled.order_id, reason: settled.already ? "already_completed" : "completed" }
      : { completed: false, order_id: null, reason: settled.kind === "no_order" ? "cart_not_found" : "complete_failed" }
  }

  const { data: carts } = await query.graph({
    entity: "cart",
    fields: ["id", "completed_at"],
    filters: { id: cartId },
  })
  const cart = carts?.[0]
  if (!cart) return { completed: false, order_id: null, reason: "cart_not_found" }
  if (cart.completed_at) {
    return { completed: true, order_id: null, reason: "already_completed" }
  }

  try {
    const { order_id } = await (deps.completeCart ?? defaultCompleteCart)(scope, cartId)
    logger.info(`[PayU Webhook] checkout session ${sessionId} → cart ${cartId} completed as ${order_id}`)
    return { completed: !!order_id, order_id, reason: order_id ? "completed" : "no_order" }
  } catch (e: any) {
    // Typically "payment not authorized" (PayU has no success for the txnid
    // yet) — PayU retries the webhook, and the buyer's redirect may still land.
    logger.warn(`[PayU Webhook] checkout session ${sessionId} (cart ${cartId}) not completed: ${e?.message ?? e}`)
    return { completed: false, order_id: null, reason: "complete_failed" }
  }
}
