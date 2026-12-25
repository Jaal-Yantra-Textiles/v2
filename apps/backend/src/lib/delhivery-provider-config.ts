/**
 * #343 — when, and how, the Delhivery fulfillment provider is registered.
 *
 * medusa-config.prod.ts registers Delhivery with `delhiveryProviderOptions()`,
 * so the rule lives here, where a unit test can read it. Same shape as
 * payu-provider-config.ts.
 *
 *  - JYT itself (profile `full`): exactly as before. Registered only when
 *    `DELHIVERY_API_TOKEN` is set, with that token. Partner-owned shipping
 *    rows are never used for JYT's own bookings.
 *  - A partner's dedicated instance (profile `store`): ALWAYS registered, in
 *    partner-only mode, and any `DELHIVERY_*` env is ignored. Founder, 25 Dec
 *    2026: the partner brings their own Delhivery account (Settings →
 *    Providers → Shipping, signed into their instance), stored encrypted in
 *    the instance's own database. Until they do, pricing and booking refuse
 *    with a clear message, so nothing is ever booked on an account that isn't
 *    the partner's.
 *
 * Keep this file free of imports: medusa-config loads it at boot.
 */

export type DelhiveryProviderOptions = {
  api_token?: string
  sandbox?: boolean
  /** Instance only: no env token; the partner's own row, or a refusal. */
  partner_credentials_only?: true
}

/**
 * The Delhivery provider's `options`, or null when it is not registered.
 * (The `resolve: "./src/modules/shipping-providers/delhivery"` stays written
 * out in medusa-config.prod.ts: the dev/prod parity check reads it there.)
 */
export function delhiveryProviderOptions(
  env: Record<string, string | undefined> = process.env
): DelhiveryProviderOptions | null {
  if (env.JYT_INSTANCE_PROFILE === "store") {
    return { partner_credentials_only: true }
  }

  if (!env.DELHIVERY_API_TOKEN) return null

  return {
    api_token: env.DELHIVERY_API_TOKEN,
    sandbox: env.DELHIVERY_SANDBOX === "true",
  }
}
