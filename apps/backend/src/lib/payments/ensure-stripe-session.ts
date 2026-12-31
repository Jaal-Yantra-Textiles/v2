/**
 * Ensure a payment collection has a usable Stripe session (#1985).
 *
 * An order EDIT that raises the total creates a second payment collection with
 * an outstanding amount and **no payment sessions at all** — nothing in the
 * order-edit flow mints one. Until something does, there is no `client_secret`,
 * so there is nothing for a buyer to pay against and nothing for a payment page
 * to render.
 *
 * The deposit and the balance each already have a rail that ends in a hosted
 * Stripe page; both get their session from a workflow that runs BEFORE the page
 * is opened. An edit has no such workflow, so the page has to be able to mint
 * one on demand — which is what this does.
 *
 * ## Why not a Stripe Payment Link
 *
 * The same reason `stripe/pay/balance` gives: a Payment Link's charge arrives as
 * an object with no payment collection, no order association and nothing for the
 * admin to capture or reconcile against. Mounting the Payment Element on the
 * collection's OWN Medusa session keeps the money in the records the order
 * already uses, so `paid_total` moves by itself.
 *
 * ## Partner routing
 *
 * Resolved here rather than in the provider: payment providers run in an
 * isolated module container and cannot resolve a partner themselves. This
 * mirrors the store route
 * (`/store/payment-collections/:id/payment-sessions`) — the two must agree,
 * because a buyer can reach the same collection through either.
 *
 * Best-effort, exactly as that route is: no partner / no active config → empty
 * context → the provider keeps its platform behaviour.
 *
 * ## 🔴 The mint can fail on DATA, not code
 *
 * `createPaymentSessionsWorkflow` throws
 * `Payment provider pp_stripe_stripe is not enabled in the cart's region <id>`
 * when the order's region has no Stripe provider attached. Measured locally
 * against a real collection. That is an operator condition, not a bug, and the
 * page must degrade to "cannot be opened just now" rather than 500 — so the
 * reason is logged precisely and the buyer is told something they can act on.
 *
 * A collection whose order already carries an authorised Stripe session is
 * proof the region is configured, which is the common case for an order edit:
 * the deposit went through the same region minutes or weeks earlier.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createPaymentSessionsWorkflow } from "@medusajs/core-flows"

import {
  resolvePartnerConnect,
  connectContext,
  CONNECT_CHECKOUT_PROVIDER_ID,
} from "../../modules/stripe-connect-payment/lib/resolve-connect"
import { resolveSalesChannelForCollection } from "../../modules/payu-payment/lib/resolve-partner-creds"
import { depositForCollection } from "../buying-requests/deposit-lookup"
import { resolveCollectionPaymentContext } from "./resolve-collection-customer"
import { isPayuProviderId } from "./is-payu-provider"
import { STRIPE_AU_PROVIDER_ID } from "./stripe-accounts"

/** The Medusa Stripe provider id. */
export const STRIPE_PROVIDER_ID = "pp_stripe_stripe"

/**
 * PURE: which Stripe provider to open a session with, given the providers the
 * ORDER'S REGION actually has enabled.
 *
 * 🔴 Asking for `pp_stripe_stripe` unconditionally is wrong and fails loudly:
 * `createPaymentSessionsWorkflow` throws "Payment provider pp_stripe_stripe is
 * not enabled in the cart's region <id>". Measured against a real region that
 * has ONLY `pp_stripe-connect_stripe-connect` enabled — which is the ordinary
 * shape for a partner storefront, since `/store/payment-providers` hands an
 * onboarded partner the Connect provider (#985).
 *
 * Follows the same rule as `dedupeStripeProviders`, deliberately: a buyer must
 * be charged through the same provider whichever door they came in by. The
 * preferred provider is only chosen when it is actually enabled, so a region
 * carrying just one of the two is never left with nothing.
 *
 * Returns null when the region enables no Stripe provider at all — the caller
 * then renders "unavailable" rather than throwing.
 */
export function stripeProviderCandidates(
  regionProviderIds: Array<string | null | undefined>,
  connected: boolean
): string[] {
  const stripe = (regionProviderIds ?? []).filter((id): id is string =>
    String(id ?? "").includes("stripe")
  )
  if (!stripe.length) return []

  // Same order as `dedupeStripeProviders`: Connect for an onboarded partner,
  // else JYT's Australian account where the region enables it, else the main one.
  const order = connected
    ? [CONNECT_CHECKOUT_PROVIDER_ID, STRIPE_AU_PROVIDER_ID, STRIPE_PROVIDER_ID]
    : [STRIPE_AU_PROVIDER_ID, STRIPE_PROVIDER_ID]
  const first = order.filter((id) => stripe.includes(id))
  const rest = stripe.filter((id) => !first.includes(id))
  return [...first, ...rest]
}

/** The provider to try first. Thin wrapper over `stripeProviderCandidates`. */
export function pickStripeProviderId(
  regionProviderIds: Array<string | null | undefined>,
  connected: boolean
): string | null {
  return stripeProviderCandidates(regionProviderIds, connected)[0] ?? null
}

/** Fields a payment page needs off a collection. Shared so the read that
 *  decides "already paid" and the read that renders cannot disagree. */
export const COLLECTION_PAGE_FIELDS = [
  "id",
  "amount",
  "status",
  "currency_code",
  "payment_sessions.id",
  "payment_sessions.provider_id",
  "payment_sessions.status",
  "payment_sessions.amount",
  "payment_sessions.data",
  "payment_sessions.created_at",
  "payments.id",
  "payments.amount",
  "payments.captured_at",
]

/**
 * PURE: the Stripe session on a collection, or null.
 *
 * Matches on `provider_id` CONTAINING "stripe" rather than equalling the
 * default id — a Connect-routed session carries a different provider id, and
 * an exact match would silently miss it and mint a duplicate session.
 * Exported for unit testing.
 */
export function pickStripeSession(collection: any): any | null {
  const sessions = (collection?.payment_sessions ?? []) as any[]
  return (
    sessions.find((s) => String(s?.provider_id ?? "").includes("stripe")) ?? null
  )
}

/** Session states that hold no money yet, so the session can be replaced. */
const UNPAID_SESSION_STATUSES = new Set(["pending", "requires_more", "error"])

/**
 * PURE: was this unpaid Stripe session minted for a DIFFERENT amount than the
 * collection now asks for?
 *
 * 🔴 A session's PaymentIntent keeps the amount it was created with. Core's
 * `createOrUpdateOrderPaymentCollectionWorkflow` moves a collection's amount
 * after an order edit but never touches its sessions, so the page showed the
 * new figure and Stripe charged the old one: order #5005 (2026-11-02) was
 * labelled A$347.36 and charged A$220.34. A stale session must be replaced
 * before anyone is asked to pay against it.
 *
 * Only an UNPAID session counts — an authorised or captured one is money, and
 * core refuses to replace it anyway. A session with no amount is left alone.
 * Exported for unit testing.
 */
export function isStaleStripeSession(collection: any, session: any): boolean {
  if (!session || !UNPAID_SESSION_STATUSES.has(String(session.status ?? ""))) {
    return false
  }
  // `Number(null)` is 0 — a missing amount must not read as "minted for 0".
  if (session.amount == null || collection?.amount == null) return false
  const want = Number(collection.amount)
  const have = Number(session.amount)
  if (!Number.isFinite(want) || !Number.isFinite(have)) return false
  return Math.round(want * 100) !== Math.round(have * 100)
}

/**
 * PURE: is there nothing left to pay on this collection?
 *
 * `status` is the primary signal; a captured payment is the backstop for the
 * window where a webhook has recorded the money but the collection status has
 * not caught up. Either one means "paid" — a buyer must never be shown a
 * payment form for money they have already sent.
 *
 * Exported for unit testing.
 */
export function isCollectionSettled(collection: any): boolean {
  const status = String(collection?.status ?? "")
  if (status === "completed" || status === "authorized" || status === "paid") {
    return true
  }
  return ((collection?.payments ?? []) as any[]).some((p) => !!p?.captured_at)
}

/**
 * Read a payment collection with everything a page needs.
 * Returns null when it does not exist — the caller renders "not a valid link"
 * rather than throwing, because the id in the URL comes from a buyer.
 */
export async function readCollectionForPage(
  scope: any,
  collectionId: string
): Promise<any | null> {
  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
  try {
    const { data } = await query.graph({
      entity: "payment_collection",
      fields: COLLECTION_PAGE_FIELDS,
      filters: { id: collectionId },
    })
    return (data?.[0] as any) ?? null
  } catch {
    return null
  }
}

/**
 * The order behind a payment collection, with the routing facts a session needs.
 *
 * 🔴 An order-EDIT collection has NO CART. `resolveSalesChannelForCollection`
 * walks `cart_payment_collection` → cart, which is the right path for a
 * checkout and returns nothing here — so the partner routing and the region
 * both have to come from the ORDER instead. Reading only the cart link is why
 * this silently lost the region, and the region is what decides which Stripe
 * provider may be used at all.
 *
 * Returns empty fields rather than throwing; every caller degrades.
 */
export async function resolveCollectionOrderRouting(
  scope: any,
  collectionId: string
): Promise<{
  orderId?: string
  /** Set for a buying request deposit (#2984), which has no order and no cart. */
  depositId?: string
  regionId?: string
  salesChannelId?: string
  regionProviderIds: string[]
}> {
  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
  const empty = { regionProviderIds: [] as string[] }

  const { data: links } = await query
    .graph({
      entity: "order_payment_collection",
      filters: { payment_collection_id: collectionId },
      fields: ["order_id"],
    })
    .catch(() => ({ data: [] }))

  const orderId = links?.[0]?.order_id

  /**
   * Order first, then cart. A collection raised by an EDIT hangs off the order;
   * one raised at CHECKOUT hangs off the cart. Both carry a region, and it is
   * the region — not the collection — that decides which providers may be used,
   * so whichever link exists has to be followed.
   */
  let holder: any = null
  if (orderId) {
    const { data } = await query
      .graph({
        entity: "order",
        filters: { id: orderId },
        fields: ["id", "region_id", "sales_channel_id"],
      })
      .catch(() => ({ data: [] }))
    holder = data?.[0] ?? null
  }

  if (!holder) {
    const { data: cartLinks } = await query
      .graph({
        entity: "cart_payment_collection",
        filters: { payment_collection_id: collectionId },
        fields: ["cart_id"],
      })
      .catch(() => ({ data: [] }))
    const cartId = cartLinks?.[0]?.cart_id
    if (cartId) {
      const { data } = await query
        .graph({
          entity: "cart",
          filters: { id: cartId },
          fields: ["id", "region_id", "sales_channel_id"],
        })
        .catch(() => ({ data: [] }))
      holder = data?.[0] ?? null
    }
  }

  const deposit = holder || orderId ? null : await depositForCollection(scope, collectionId)
  if (deposit) holder = deposit

  if (!holder?.region_id) {
    return { ...(orderId ? { orderId } : {}), regionProviderIds: [] }
  }

  const { data: regions } = await query
    .graph({
      entity: "region",
      filters: { id: holder.region_id },
      fields: ["id", "payment_providers.id"],
    })
    .catch(() => ({ data: [] }))

  const regionProviderIds = ((regions?.[0]?.payment_providers ?? []) as any[])
    .map((p) => p?.id)
    .filter((id): id is string => typeof id === "string")

  return {
    ...(orderId ? { orderId } : {}),
    ...(deposit ? { depositId: deposit.id } : {}),
    regionId: holder.region_id ?? undefined,
    salesChannelId: holder.sales_channel_id ?? undefined,
    regionProviderIds,
  }
}

/**
 * Give `collectionId` a Stripe session if it has none, and return the
 * collection re-read afterwards.
 *
 * Idempotent by construction: an existing Stripe session short-circuits, so
 * reopening the link does not mint a second PaymentIntent and does not replace
 * the one the buyer may already be part-way through — unless that session is
 * unpaid and was minted for a different amount (`isStaleStripeSession`).
 *
 * 🔴 Never throws. A failure here must degrade to "this link cannot be opened
 * just now" — a page that 500s tells the buyer nothing and tells us nothing
 * either. The reason is logged; the buyer is told to ask for a new link.
 */
export async function ensureStripeSessionForCollection(
  scope: any,
  collectionId: string,
  /** `optional`: the shop has another way to pay, so having no Stripe is not a fault. */
  { optional = false }: { optional?: boolean } = {}
): Promise<{ collection: any | null; session: any | null; created: boolean }> {
  const logger: any = scope.resolve(ContainerRegistrationKeys.LOGGER)

  let collection = await readCollectionForPage(scope, collectionId)
  if (!collection) {
    return { collection: null, session: null, created: false }
  }

  // A replaced link takes no more money (see order-link-refresh).
  if (collection.status === "canceled") {
    return { collection, session: null, created: false }
  }

  const existing = pickStripeSession(collection)
  if (existing && !isStaleStripeSession(collection, existing)) {
    return { collection, session: existing, created: false }
  }
  if (existing) {
    // Falls through to a fresh mint: core's create deletes the unpaid session
    // first, so the buyer is only ever shown a PaymentIntent for today's amount.
    logger?.warn?.(
      `[pay-collection] session ${existing.id} on ${collectionId} is for ${existing.amount} ` +
        `but the collection is ${collection.amount}; replacing it`
    )
  }

  // Settled collections never get a session — minting one would create a
  // PaymentIntent for money that has already arrived.
  if (isCollectionSettled(collection)) {
    return { collection, session: null, created: false }
  }

  const routing = await resolveCollectionOrderRouting(
    scope,
    collectionId
  ).catch(() => ({ regionProviderIds: [] as string[] }) as any)

  // Cart link first (a checkout collection), then the order (an edit's).
  const salesChannelId =
    (await resolveSalesChannelForCollection(scope, collectionId).catch(
      () => undefined
    )) ?? routing.salesChannelId

  const connect = await resolvePartnerConnect(
    scope,
    salesChannelId,
    Number(process.env.STRIPE_CONNECT_DEFAULT_FEE_PERCENT) || 0
  ).catch(() => null)

  // The shop that sold it decides, as in `/store/payment-providers`. No shop
  // known means JYT's own Stripe: a region is shared by many partners and says
  // nothing about whose sale this is.
  const candidates = stripeProviderCandidates(
    routing.regionProviderIds,
    !!connect
  )
  if (!candidates.length && optional) return { collection, session: null, created: false }
  if (!candidates.length) {
    logger?.error?.(
      `[pay-collection] no Stripe provider enabled for collection=${collectionId} ` +
        `region=${routing.regionId ?? "unknown"} ` +
        `providers=[${routing.regionProviderIds.join(",") || "none"}]`
    )
    return { collection, session: null, created: false }
  }

  const context = {
    ...(salesChannelId ? { sales_channel_id: salesChannelId } : {}),
    ...connectContext(connect),
  }

  const { customer_id } = await resolveCollectionPaymentContext(
    scope,
    collectionId
  ).catch(() => ({ customer_id: undefined }) as any)

  /**
   * Try each enabled Stripe provider, preferred first.
   *
   * 🔴 A region can ENABLE a provider the container does not REGISTER — proven
   * locally, where the India region enables `pp_stripe-connect_stripe-connect`
   * and the module resolves to "Unable to retrieve the payment provider with
   * id". Region config and module registration are edited in different places
   * and drift. On a page a buyer has opened to pay us, falling through to the
   * other Stripe provider is worth far more than being right about which one
   * "should" have worked.
   */
  /**
   * 🔴 The workflow deletes the collection's other sessions. A PayU one may
   * still be paid (PayU cannot cancel) and must stay, so then the payment
   * module makes the Stripe session by itself.
   */
  const keepOthers = ((collection.payment_sessions ?? []) as any[]).some((s) => isPayuProviderId(s?.provider_id))
  const payments: any = keepOthers ? scope.resolve(Modules.PAYMENT) : null
  if (keepOthers && existing) await payments.deletePaymentSession(existing.id).catch(() => null)

  let minted = false
  let lastError: string | null = null
  for (const providerId of candidates) {
    try {
      if (keepOthers) {
        await payments.createPaymentSession(collectionId, {
          provider_id: providerId,
          amount: collection.amount,
          currency_code: collection.currency_code,
          data: {},
          context,
        })
      } else {
        await createPaymentSessionsWorkflow(scope).run({
          input: {
            payment_collection_id: collectionId,
            provider_id: providerId,
            ...(customer_id ? { customer_id } : {}),
            ...(Object.keys(context).length ? { context } : {}),
          },
        })
      }
      minted = true
      break
    } catch (e: any) {
      lastError = e?.message ?? String(e)
      logger?.warn?.(
        `[pay-collection] provider ${providerId} failed for ${collectionId}: ${lastError}`
      )
    }
  }

  if (!minted) {
    logger?.error?.(
      `[pay-collection] session creation failed for ${collectionId} after trying ` +
        `[${candidates.join(",")}]: ${lastError}`
    )
    return { collection, session: null, created: false }
  }

  // Re-read rather than trusting the workflow's return: the session we render
  // must be the one actually persisted on the collection.
  collection = await readCollectionForPage(scope, collectionId)
  return {
    collection,
    session: pickStripeSession(collection),
    created: true,
  }
}
