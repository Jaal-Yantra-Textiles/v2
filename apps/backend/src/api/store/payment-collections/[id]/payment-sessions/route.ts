import {
  MedusaRequest,
  MedusaResponse,
  refetchEntity,
} from "@medusajs/framework/http"
import { createPaymentSessionsWorkflow } from "@medusajs/core-flows"
import {
  resolvePartnerPayuCredentials,
  resolveSalesChannelForCollection,
  payuContext,
} from "../../../../../modules/payu-payment/lib/resolve-partner-creds"
import {
  resolvePartnerConnect,
  connectContext,
} from "../../../../../modules/stripe-connect-payment/lib/resolve-connect"
import {
  resolvePartnerBtcpayStore,
  btcpayContext,
} from "../../../../../modules/btcpay-payment/lib/resolve-partner-store"
import { depositForCollection } from "../../../../../lib/buying-requests/deposit-lookup"
import { resolveCollectionPaymentContext } from "../../../../../lib/payments/resolve-collection-customer"
import { saveCardSessionData } from "../../../../../lib/payments/save-card-intent"
import { stripReservedPayuSessionKeys } from "../../../../../lib/payments/payu-session-reserved-keys"
import { ensureCartPaymentCollection } from "../../../../../lib/payments/ensure-cart-collection"
import { syncCodFeeForSession } from "../../../../../lib/cod/cod-fee"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

const DEFAULT_FIELDS = ["id", "currency_code", "amount", "*payment_sessions"]

/**
 * Override of the core store payment-sessions route
 * (POST /store/payment-collections/:id/payment-sessions).
 *
 * Behaviourally identical to core, EXCEPT that for a partner storefront we
 * resolve the owning partner's merchant routing UPSTREAM here — where `query`
 * and other modules are available — and pass it to the provider via the
 * payment-session `context`. Payment providers run in an isolated module
 * container and cannot resolve the partner themselves.
 *
 *   • PayU  — resolves the partner's merchant credentials; without this the
 *     provider silently fell back to the platform's global PayU credentials,
 *     i.e. a partner's sale would be charged into JYT's own PayU account.
 *   • Stripe — when the buyer is handed the Connect provider (an onboarded
 *     partner — see the /store/payment-providers override, #985), resolve the
 *     partner's active connected account + plan fee so the charge routes a
 *     direct charge into the merchant's account (application fee to the
 *     platform). Previously this resolution only happened on the hosted payment
 *     page (`init-session.ts`), so a buyer selecting Stripe via the standard
 *     checkout never routed to the merchant.
 *
 * Resolution is best-effort in both cases: no partner / no active config →
 * empty context → provider keeps its legacy platform behaviour. Only PayU/Stripe
 * sessions incur the extra lookups.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const collectionId = req.params.id
  const { provider_id, data } = req.body as {
    provider_id: string
    data?: Record<string, unknown>
  }

  await assertLinkOpen(req, collectionId)

  let context: Record<string, unknown> | undefined
  const pid = String(provider_id || "")
  if (pid.includes("payu")) {
    const salesChannelId = await resolveSalesChannelForCollection(
      req.scope,
      collectionId
    ).catch(() => undefined)
    const creds = await resolvePartnerPayuCredentials(
      req.scope,
      salesChannelId
    ).catch(() => null)
    const ctx = payuContext(creds)
    if (Object.keys(ctx).length) {
      context = ctx
    }
  } else if (pid.includes("pp_bitcoin")) {
    // Bitcoin: route a partner storefront's invoice to the partner's BTCPay
    // store (their wallet). None configured → our store.
    const salesChannelId = await resolveSalesChannelForCollection(
      req.scope,
      collectionId
    ).catch(() => undefined)
    const store = await resolvePartnerBtcpayStore(req.scope, salesChannelId).catch(() => null)
    const ctx = btcpayContext(store)
    if (Object.keys(ctx).length) {
      context = ctx
    }
  } else if (pid.includes("stripe")) {
    const salesChannelId = await resolveSalesChannelForCollection(
      req.scope,
      collectionId
    ).catch(() => undefined)
    const connect = await resolvePartnerConnect(
      req.scope,
      salesChannelId,
      Number(process.env.STRIPE_CONNECT_DEFAULT_FEE_PERCENT) || 0
    ).catch(() => null)
    const ctx = {
      ...(salesChannelId ? { sales_channel_id: salesChannelId } : {}),
      ...connectContext(connect),
    }
    if (Object.keys(ctx).length) {
      context = ctx
    }
  }

  /**
   * 🔴 Put a deposit back BEFORE the card session is created (order #5022,
   * 2026-11-26: a 50% design-order deposit charged in full, 195 not 97.50).
   *
   * Core refreshes a cart's payment collection to the FULL cart total on every
   * cart update (address, shipping method, region, promo). The JS SDK then
   * posts straight here when the cart already has a collection, skipping
   * /store/payment-collections, the only place that re-aligned a deposit. So
   * the session was opened for whatever the collection held, i.e. the total.
   *
   * ensureCartPaymentCollection is a no-op for an ordinary cart, re-aligns a
   * manual deposit, and refuses a drifted quote deposit rather than charge it.
   */
  /**
   * The ₹200 COD fee (2026-11-27): on for a cash session on a courier cart
   * that may pay cash, off for anything else. Before the deposit re-align and
   * the session, because it changes the total the session is opened for.
   */
  const feeCartId = await cartIdForCollection(req, collectionId)
  if (feeCartId) {
    await syncCodFeeForSession(req.scope, feeCartId, pid)
  }

  await realignDepositForCollection(req, collectionId)

  const {
    customer_id: cartCustomerId,
    plan,
    currency_code: cartCurrency,
  } = await resolveCollectionPaymentContext(req.scope, collectionId).catch(
    () => ({ customer_id: undefined, plan: undefined, currency_code: undefined })
  )

  await createPaymentSessionsWorkflow(req.scope).run({
    input: {
      payment_collection_id: collectionId,
      provider_id,
      /**
       * 🔴 From the CART, falling back to the authenticated caller — not the
       * other way round, and never auth alone.
       *
       * `auth_context.actor_id` is undefined for a guest, and a B2B quote
       * buyer is deliberately a guest. That made the account holder — and so
       * the saved card — impossible for exactly the buyers we want to keep a
       * card for. See `resolveCollectionCustomerId`.
       */
      customer_id: cartCustomerId ?? (req as any).auth_context?.actor_id,
      /**
       * The save-card flag is decided HERE, not accepted from the caller.
       *
       * A storefront that forgot to ask would silently lose the card, and the
       * loss would not surface until the balance was due weeks later. The
       * server knows whether a balance follows — so the server says so, and a
       * caller-supplied value cannot turn it off.
       */
      /**
       * 🔴 The buyer's `data` minus the keys a provider reads as FACTS (#2574):
       * PayU status / ids / proof, and partner merchant credentials — injecting
       * your own PayU account's key+salt made the provider verify against it.
       */
      data: {
        ...stripReservedPayuSessionKeys(data),
        ...(plan
          ? saveCardSessionData(plan, {
              providerId: provider_id,
              currencyCode: cartCurrency,
            })
          : {}),
      },
      ...(context ? { context } : {}),
    },
  })

  const paymentCollection = await refetchEntity({
    entity: "payment_collection",
    idOrFilter: collectionId,
    scope: req.scope,
    fields: req.queryConfig?.fields ?? DEFAULT_FIELDS,
  })

  res.status(200).json({ payment_collection: paymentCollection })
}

/** A payment link replaced after an order edit takes no new payment. */
async function assertLinkOpen(req: MedusaRequest, collectionId: string) {
  // A buying request deposit (#2984) is paid on its own page, which offers
  // Stripe and PayU only. Here a caller could name any provider.
  if (await depositForCollection(req.scope, collectionId)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Please pay this deposit from its payment page.")
  }
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "payment_collection",
    filters: { id: collectionId },
    fields: ["id", "status"],
  })
  if (data?.[0]?.status === "canceled") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This payment link no longer works. Please use the newest one we sent you."
    )
  }
}

async function cartIdForCollection(
  req: MedusaRequest,
  collectionId: string
): Promise<string | null> {
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: links } = await query.graph({
    entity: "cart_payment_collection",
    filters: { payment_collection_id: collectionId },
    fields: ["cart_id"],
  })
  return links?.[0]?.cart_id ?? null
}

async function realignDepositForCollection(req: MedusaRequest, collectionId: string) {
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: links } = await query.graph({
    entity: "cart_payment_collection",
    filters: { payment_collection_id: collectionId },
    fields: ["cart_id"],
  })
  const cartId = links?.[0]?.cart_id
  if (!cartId) return
  const { data: carts } = await query.graph({
    entity: "cart",
    filters: { id: cartId },
    fields: ["id", "currency_code", "total", "payment_collection.id", "payment_collection.amount"],
  })
  const cart = carts?.[0]
  if (!cart) return
  await ensureCartPaymentCollection(req.scope, cart)
}
