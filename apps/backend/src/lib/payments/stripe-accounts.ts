/**
 * JYT runs more than one Stripe account.
 *
 *   • `pp_stripe_stripe`     — JYT's main account (STRIPE_API_KEY)
 *   • `pp_stripe_stripe-au`  — JYT's Australian account (STRIPE_AU_KEY), the
 *                              default for the Australia region
 *
 * Both are the stock `@medusajs/medusa/payment-stripe` provider registered
 * twice with different ids (see medusa-config.ts / medusa-config.prod.ts), so
 * the provider id is `pp_<stripe identifier>_<config id>`. The stock package
 * also registers its method variants per account (`pp_stripe-ideal_stripe-au`
 * …), which is why matching is on the `_stripe-au` suffix.
 *
 * 🔴 A PaymentIntent belongs to the account that created it. Stripe.js must be
 * loaded with THAT account's publishable key, or confirming the intent fails
 * with "No such payment_intent". So the key a page renders with is chosen by
 * the session's provider id, never by a global env var.
 */

/** The config id the Australian account is registered under. */
export const STRIPE_AU_CONFIG_ID = "stripe-au"

/** The buyer-facing provider id of the Australian account. */
export const STRIPE_AU_PROVIDER_ID = "pp_stripe_stripe-au"

/** Is this provider id (any method variant) on the Australian account? */
export function isStripeAuProvider(providerId?: string | null): boolean {
  return String(providerId ?? "").endsWith(`_${STRIPE_AU_CONFIG_ID}`)
}

/**
 * The publishable key that matches the account a session was created on.
 * Returns null when that account has no key configured, so the caller can
 * render "unavailable" rather than a form that cannot confirm.
 */
export function stripePublishableKeyFor(
  providerId?: string | null,
  env: Record<string, string | undefined> = process.env
): string | null {
  if (isStripeAuProvider(providerId)) {
    return env.STRIPE_AU_PUB_KEY || null
  }
  return env.STRIPE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_STRIPE_KEY || null
}
