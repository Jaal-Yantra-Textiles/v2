/**
 * Complete a cart into an order from an externally-verified payment (a paid
 * PayU payment link). The link is collected out-of-band on PayU's side, so we
 * attach a payment session on the cart and run the standard completeCartWorkflow
 * — the same end state as a normal checkout.
 *
 * Provider resolution (no hard dependency on a manual provider being enabled):
 *  - prefer the region's own PayU provider (`pp_payu_*`). Its authorizePayment
 *    re-verifies the txn via PayU's verify_payment and returns captured, so the
 *    order records a real PayU payment. INR regions only need PayU enabled.
 *  - else fall back to `pp_system_default` (manual) with the external ref.
 *  - `PAYU_LINK_COMPLETE_PROVIDER` overrides the choice.
 *
 * Idempotent: if the cart is already completed (duplicate webhook), it returns
 * the existing order id instead of throwing.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  completeCartWorkflow,
  createPaymentSessionsWorkflow,
} from "@medusajs/medusa/core-flows"

import { EXTERNAL_PAYMENT_KEY } from "../../../../lib/pickup-cash"
import { ensureCartPaymentCollection } from "../../../../lib/payments/ensure-cart-collection"

export type CompleteResult = {
  order_id: string | null
  already_completed: boolean
}

/**
 * Pick the provider to authorize the out-of-band payment with, from the
 * region's enabled providers. Prefer PayU (so the order books a real PayU
 * payment), then a manual provider, then whatever is enabled.
 */
export function resolveCompletionProvider(
  regionProviders: Array<{ id: string; is_enabled?: boolean }> | undefined,
  override?: string
): string {
  if (override) return override
  const enabled = (regionProviders ?? [])
    .filter((p) => p?.is_enabled !== false)
    .map((p) => p.id)
  return (
    enabled.find((id) => id.includes("payu")) ??
    (enabled.includes("pp_system_default") ? "pp_system_default" : undefined) ??
    enabled[0] ??
    "pp_system_default"
  )
}

/** Session payload the chosen provider authorizes against. */
export function buildSessionData(
  provider: string,
  ref?: Record<string, unknown>
): Record<string, unknown> | undefined {
  if (provider.includes("payu")) {
    // PayU.authorizePayment re-verifies `txnid` with PayU and checks the amount.
    // On a NEW session initiatePayment overwrites it, so the caller re-applies
    // this with updatePaymentSession (see below).
    return {
      payu_status: "success",
      txnid: ref?.txnid,
      mihpayid: ref?.mihpayid,
      mode: ref?.mode,
      bank_ref_num: ref?.bank_ref_num,
    }
  }
  return ref ? { external_payment: ref } : undefined
}

export async function completeCartFromExternalPayment(
  scope: any,
  cartId: string,
  ref?: Record<string, unknown>
): Promise<CompleteResult> {
  const logger: any = scope.resolve(ContainerRegistrationKeys.LOGGER)
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data: carts } = await query.graph({
    entity: "cart",
    fields: [
      "id",
      "completed_at",
      "metadata",
      // Needed to plan the collection amount (#1451): a deposit is checked
      // against the cart's own total and currency before it is charged.
      "total",
      "currency_code",
      "region.payment_providers.id",
      "region.payment_providers.is_enabled",
      "payment_collection.id",
      // #1451 — the seam refuses rather than reuse a collection whose amount
      // disagrees with the payment schedule, so it must be able to see it.
      "payment_collection.amount",
      "payment_collection.payment_sessions.id",
      "payment_collection.payment_sessions.provider_id",
      "payment_collection.payment_sessions.currency_code",
      "payment_collection.payment_sessions.amount",
      "payment_collection.payment_sessions.data",
    ],
    filters: { id: cartId },
  })
  const cart = carts?.[0] as any
  if (!cart) {
    throw new Error(`Cart ${cartId} not found`)
  }

  // Idempotency: already turned into an order by an earlier (duplicate) event.
  // The order id is read from the cart metadata marker stamped at completion
  // (below) — Medusa's order↔cart relation is a link, not a queryable
  // `order.cart_id` column, so we can't filter orders by cart id directly.
  if (cart.completed_at) {
    return {
      order_id: (cart.metadata as any)?.payu_order_id ?? null,
      already_completed: true,
    }
  }

  const provider = resolveCompletionProvider(
    cart.region?.payment_providers,
    process.env.PAYU_LINK_COMPLETE_PROVIDER
  )

  /**
   * Ensure a payment collection FOR THE RIGHT AMOUNT (#1451) — the same seam
   * the Stripe rail uses, so the two cannot disagree about what a deposit is.
   */
  const { id: pcId } = await ensureCartPaymentCollection(scope, cart)

  // Ensure a session on the chosen provider to authorize (paid out-of-band).
  const sessions: any[] = cart.payment_collection?.payment_sessions || []
  const isPayu = provider.includes("payu")
  /**
   * 🔴 A NON-PayU provider (the cash provider fallback) always gets a FRESH
   * session carrying `external_payment`: that marker is what tells courier
   * cash on delivery (2026-11-27) the order is already paid — without it the
   * cash provider + a courier method reads as COD and the courier would
   * collect the total again. A session the buyer opened lacks it, and it
   * cannot be added by update (the system provider's update replaces the data
   * with `{}`); creating a session keeps caller data and replaces the old one.
   * Server-only: the store payment-sessions route strips the key.
   */
  let existing = isPayu ? sessions.find((s) => s.provider_id === provider) : undefined
  if (!existing) {
    const { result: created } = await createPaymentSessionsWorkflow(scope).run({
      input: {
        payment_collection_id: pcId!,
        provider_id: provider,
        data: isPayu
          ? buildSessionData(provider, ref)
          : { external_payment: ref ?? { source: "payu_link" } },
      },
    })
    existing = created as any
  }
  if (provider.includes("payu") && existing?.id) {
    /**
     * 🔴 Point the session at the VERIFIED link txn (#2574). A new session got
     * a fresh txnid from initiatePayment (Medusa stores {...caller, ...provider}
     * data, so ours was overwritten); a checkout session already on the cart
     * carries the buyer's own unpaid one. Either way authorize must re-verify
     * the link's txnid with PayU. Only server code writes `txnid`: the store
     * payment-sessions route strips it and /store/payu/complete never sets it.
     */
    const paymentModule: any = scope.resolve(Modules.PAYMENT)
    await paymentModule.updatePaymentSession({
      id: existing.id,
      currency_code: existing.currency_code ?? cart.currency_code,
      amount: existing.amount,
      data: { ...(existing.data ?? {}), ...buildSessionData(provider, ref) },
    })
  }

  // Standard completion → order.
  const { result } = await completeCartWorkflow(scope).run({ input: { id: cartId } })
  const orderId = (result as any)?.id ?? null
  logger.info(`[PayU Link] cart ${cartId} completed via ${provider} → order ${orderId}`)

  // The cash provider keeps nothing of the session, so its payment looks like
  // cash in somebody's hand. Say on the payment itself that JYT was paid.
  if (orderId && !isPayu) {
    try {
      const { data: orders } = await query.graph({
        entity: "order",
        fields: ["id", "payment_collections.payments.id", "payment_collections.payments.metadata"],
        filters: { id: orderId },
      })
      const paymentModule: any = scope.resolve(Modules.PAYMENT)
      for (const pc of (orders?.[0] as any)?.payment_collections ?? []) {
        for (const p of pc?.payments ?? []) {
          await paymentModule.updatePayment({
            id: p.id,
            metadata: { ...(p.metadata ?? {}), [EXTERNAL_PAYMENT_KEY]: ref ?? { source: "payu_link" } },
          })
        }
      }
    } catch (e: any) {
      logger.error(`[PayU Link] order ${orderId}: could not mark its payment as paid to JYT: ${e?.message}`)
    }
  }

  // Stamp the order id on the cart so a replayed webhook can return it
  // idempotently (see the completed_at branch above). Best-effort.
  if (orderId) {
    try {
      const cartService: any = scope.resolve(Modules.CART)
      await cartService.updateCarts(cartId, {
        metadata: { ...(cart.metadata || {}), payu_order_id: orderId },
      })
    } catch (e: any) {
      logger.warn(
        `[PayU Link] failed to stamp payu_order_id on cart ${cartId}: ${e?.message}`
      )
    }
  }

  return { order_id: orderId, already_completed: false }
}
