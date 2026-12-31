import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { parseFeePercent } from "./fee"
import { STRIPE_AU_PROVIDER_ID } from "../../../lib/payments/stripe-accounts"

/**
 * The provider id that stores a partner's connected-account config AND is the
 * standard (platform-keys) Stripe checkout provider. Dual role — see #838.
 */
export const CONNECT_CONFIG_PROVIDER_ID = "pp_stripe_stripe"

/** The standard Stripe checkout provider (platform keys). Alias for clarity. */
export const STANDARD_STRIPE_PROVIDER_ID = "pp_stripe_stripe"

/** The Stripe Connect checkout provider (routes into the merchant's account). */
export const CONNECT_CHECKOUT_PROVIDER_ID = "pp_stripe-connect_stripe-connect"

export type ResolvedPartnerConnect = {
  partner_id: string
  connect_account_id: string
  fee_percent: number
}

/**
 * Resolve a storefront's owning partner + active Stripe connected account +
 * plan-derived application-fee fraction, from a cart's sales channel.
 *
 * MUST be called from a request/workflow scope (route, workflow, subscriber) —
 * NOT from inside the payment provider, whose isolated module container has no
 * access to `query` or other modules. The result is passed to the provider via
 * the payment-session `context`, keeping the provider free of cross-module deps.
 *
 * Returns null when there is no owning partner or no charge-enabled account
 * ("Connect wins when active").
 */
export const resolvePartnerConnect = async (
  scope: any,
  salesChannelId: string | undefined,
  defaultFeePercent = 0
): Promise<ResolvedPartnerConnect | null> => {
  if (!salesChannelId) return null

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data: stores } = await query
    .graph({
      entity: "store",
      filters: { default_sales_channel_id: salesChannelId },
      fields: ["id", "partner.id"],
    })
    .catch(() => ({ data: [] }))

  const partnerId = stores?.[0]?.partner?.id
  if (!partnerId) return null

  const configService = scope.resolve("partner_payment_config")
  const configs = await configService.listPartnerPaymentConfigs({
    partner_id: partnerId,
    provider_id: CONNECT_CONFIG_PROVIDER_ID,
    is_active: true,
  })
  const config = configs?.[0]
  if (!config?.connect_account_id || !config?.connect_charges_enabled) {
    return null
  }

  // Application fee % from the partner's active plan.
  let feePercent = defaultFeePercent
  const { data: subs } = await query
    .graph({
      entity: "partner_subscription",
      filters: { partner_id: partnerId, status: "active" },
      fields: ["id", "plan.features"],
    })
    .catch(() => ({ data: [] }))
  const feeRaw = subs?.[0]?.plan?.features?.payment_processing_fee
  if (feeRaw != null) {
    const pct = parseFeePercent(feeRaw)
    if (pct > 0) feePercent = pct
  }

  return {
    partner_id: partnerId,
    connect_account_id: config.connect_account_id,
    fee_percent: feePercent,
  }
}

/**
 * Build the payment-session context fragment carrying the resolved connected
 * account down to the provider. Spread into `createPaymentSessionsWorkflow`'s
 * `input.context`. Empty when there's nothing to route.
 */
export const connectContext = (
  resolved: ResolvedPartnerConnect | null
): Record<string, unknown> =>
  resolved
    ? {
        connect_account_id: resolved.connect_account_id,
        connect_partner_id: resolved.partner_id,
        connect_fee_percent: resolved.fee_percent,
      }
    : {}

/**
 * Does the shop that sells through these sales channels take card payments in
 * its OWN Stripe account (onboarded + charges enabled)?
 *
 * Drives the buyer-facing `/store/payment-providers` override (#985). It asks
 * `resolvePartnerConnect`, the same question the payment session is routed by,
 * so the Stripe a buyer is offered is the one they are charged on.
 *
 * 🔴 Never decided by region. A region is shared: every partner is linked to
 * it, so "the region's partner" was whichever link came first, and a finished
 * Connect account was skipped (or another partner's status was read).
 *
 * Several channels (one key opened to more than one shop) must all lead to the
 * same connected account; otherwise the answer is no, as it is for JYT's own
 * shops and on any failed lookup.
 */
export const shopTakesOwnStripe = async (scope: any, salesChannelIds: Array<string | null | undefined>): Promise<boolean> => {
  const ids = [...new Set(salesChannelIds.filter((id): id is string => !!id))]
  if (!ids.length) return false
  try {
    const accounts = await Promise.all(ids.map((id) => resolvePartnerConnect(scope, id)))
    return accounts.every((a) => !!a && a.connect_account_id === accounts[0]?.connect_account_id)
  } catch {
    return false
  }
}

/**
 * PURE: collapse the two Stripe providers into a single buyer-facing "Stripe",
 * choosing which one to keep by the Connect status of the shop that is selling. Non-Stripe
 * providers pass through untouched, order preserved. Exported for unit testing.
 *
 *   • connected  → keep Connect provider, drop standard
 *   • not         → keep standard provider, drop Connect
 *
 * The loser is only dropped when the intended winner is actually present, so a
 * region that happens to have only one of the two Stripe providers is never
 * left with zero Stripe options.
 */
export const dedupeStripeProviders = <T extends { id?: string | null }>(
  providers: T[],
  connected: boolean
): T[] => {
  const winner = connected ? CONNECT_CHECKOUT_PROVIDER_ID : STANDARD_STRIPE_PROVIDER_ID
  const loser = connected ? STANDARD_STRIPE_PROVIDER_ID : CONNECT_CHECKOUT_PROVIDER_ID
  const list = providers || []
  /**
   * JYT's Australian Stripe account (`pp_stripe_stripe-au`) is the default
   * wherever a region enables it: a buyer there pays the AU account, never the
   * main one. Connect still wins for an onboarded partner.
   */
  if (!connected && list.some((p) => p?.id === STRIPE_AU_PROVIDER_ID)) {
    return list.filter(
      (p) => p?.id !== STANDARD_STRIPE_PROVIDER_ID && p?.id !== CONNECT_CHECKOUT_PROVIDER_ID
    )
  }
  const hasWinner = list.some((p) => p?.id === winner)
  if (!hasWinner) return list
  return list.filter((p) => p?.id !== loser)
}
