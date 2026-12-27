import { loadStripe, Stripe } from "@stripe/stripe-js"

/**
 * JYT runs two Stripe accounts, and a PaymentIntent can only be confirmed with
 * the publishable key of the account that created it:
 *
 *   • `pp_stripe_stripe`     → NEXT_PUBLIC_STRIPE_KEY (main account)
 *   • `pp_stripe_stripe-au`  → NEXT_PUBLIC_STRIPE_AU_KEY (Australian account,
 *                              the default for the Australia region, /au)
 *
 * The backend picks the account per region; the key here follows the session's
 * provider id, so the two can never disagree. (Variants such as
 * `pp_stripe-ideal_stripe-au` end in the same suffix.)
 *
 * 🔑 `process.env.NEXT_PUBLIC_*` must be read literally for Next to inline it.
 */
const MAIN_KEY =
  process.env.NEXT_PUBLIC_STRIPE_KEY ||
  process.env.NEXT_PUBLIC_MEDUSA_PAYMENTS_PUBLISHABLE_KEY
const AU_KEY = process.env.NEXT_PUBLIC_STRIPE_AU_KEY
const MEDUSA_ACCOUNT_ID = process.env.NEXT_PUBLIC_MEDUSA_PAYMENTS_ACCOUNT_ID

export const isStripeAuProvider = (providerId?: string | null) =>
  String(providerId ?? "").endsWith("_stripe-au")

/** The publishable key for the account a session lives on, or undefined. */
export function stripeKeyFor(providerId?: string | null): string | undefined {
  return (isStripeAuProvider(providerId) ? AU_KEY : MAIN_KEY) || undefined
}

// One Stripe.js instance per key, created on first use (loadStripe must run
// in the browser, never at module scope on the server).
const promises = new Map<string, Promise<Stripe | null>>()

/**
 * Stripe.js for a session.
 *
 * 🔴 `connectAccountId` — a Stripe Connect session is a DIRECT charge created
 * on the partner's connected account (`pp_stripe-connect_stripe-connect`
 * returns it as `data.connect_account_id`). Stripe.js loaded without
 * `stripeAccount` looks for the intent on the platform account and confirming
 * fails with "No such payment_intent".
 */
export function stripePromiseFor(
  providerId?: string | null,
  connectAccountId?: string | null
): Promise<Stripe | null> | null {
  const key = stripeKeyFor(providerId)
  if (!key) return null
  // The Medusa Payments account id only belongs with the main key.
  const stripeAccount =
    connectAccountId ||
    (key === MAIN_KEY && MEDUSA_ACCOUNT_ID ? MEDUSA_ACCOUNT_ID : undefined)
  const cacheKey = `${key}|${stripeAccount ?? ""}`
  let p = promises.get(cacheKey)
  if (!p) {
    p = loadStripe(key, stripeAccount ? { stripeAccount } : undefined)
    promises.set(cacheKey, p)
  }
  return p
}

/** The connected account on a session's data, if it is a Connect charge. */
export const connectAccountOf = (data?: Record<string, unknown> | null) =>
  typeof data?.connect_account_id === "string"
    ? (data.connect_account_id as string)
    : null
