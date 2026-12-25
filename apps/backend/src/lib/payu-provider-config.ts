/**
 * #343 — when, and how, the PayU payment provider is registered.
 *
 * medusa-config.prod.ts (the file the Dockerfile copies over medusa-config.ts)
 * spreads `payuProviderEntries()` into the payment module's providers, so the
 * rule lives here, where a unit test can read it.
 *
 *  - JYT itself (profile `full`): exactly as before. Registered only when
 *    `PAYU_MERCHANT_KEY` is set, with JYT's key/salt from env as the fallback
 *    account; a partner store's own PayU account still comes in per session
 *    through `resolvePartnerPayuCredentials`.
 *  - A partner's dedicated instance (profile `store`): ALWAYS registered, in
 *    partner-only mode, and any `PAYU_*` env is ignored. Founder, 25 Dec 2026:
 *    JYT's master PayU keys never go on an instance; the partner adds their
 *    own PayU account in the portal (Settings → Payment Config, signed into
 *    their instance), stored sealed in the instance's own database. Until they
 *    do, the provider refuses to open a session with a clear message, so a
 *    checkout can never be charged into an account that isn't the partner's.
 *
 * Keep this file free of imports: medusa-config loads it at boot.
 */

export const PAYU_PROVIDER_RESOLVE = "./src/modules/payu-payment"

export type PayuProviderEntry = {
  resolve: string
  id: "payu"
  options: {
    merchant_key?: string
    merchant_salt?: string
    mode: "test" | "live"
    auto_capture: true
    /** Instance only: no fallback account; partner credentials or a refusal. */
    partner_credentials_only?: true
  }
}

const modeOf = (raw: string | undefined): "test" | "live" =>
  raw === "live" ? "live" : "test"

export function payuProviderEntries(
  env: Record<string, string | undefined> = process.env
): PayuProviderEntry[] {
  if (env.JYT_INSTANCE_PROFILE === "store") {
    return [
      {
        resolve: PAYU_PROVIDER_RESOLVE,
        id: "payu",
        options: {
          // The partner's saved row carries its own test/live mode; this is
          // only the fallback when a row has none.
          mode: modeOf(env.PAYU_MODE),
          auto_capture: true,
          partner_credentials_only: true,
        },
      },
    ]
  }

  if (!env.PAYU_MERCHANT_KEY) return []

  return [
    {
      resolve: PAYU_PROVIDER_RESOLVE,
      id: "payu",
      options: {
        merchant_key: env.PAYU_MERCHANT_KEY,
        merchant_salt: env.PAYU_MERCHANT_SALT,
        // Unchanged from before: any value other than "live" is test mode
        // inside the provider, so passing the raw value is equivalent.
        mode: (env.PAYU_MODE || "test") as "test" | "live",
        auto_capture: true,
      },
    },
  ]
}
