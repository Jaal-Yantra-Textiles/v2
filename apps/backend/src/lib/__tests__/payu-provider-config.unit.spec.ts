/**
 * #343 — PayU registration. JYT: exactly as before (only with PAYU_MERCHANT_KEY).
 * A dedicated instance: always, partner-only, and never with JYT's keys.
 */
import { payuProviderEntries } from "../payu-provider-config"

describe("payuProviderEntries", () => {
  it("JYT with PAYU_* set: the same entry medusa-config.prod.ts always built", () => {
    expect(
      payuProviderEntries({ PAYU_MERCHANT_KEY: "jyt_key", PAYU_MERCHANT_SALT: "jyt_salt", PAYU_MODE: "live" })
    ).toEqual([
      {
        resolve: "./src/modules/payu-payment",
        id: "payu",
        options: { merchant_key: "jyt_key", merchant_salt: "jyt_salt", mode: "live", auto_capture: true },
      },
    ])
  })

  it("JYT with PAYU_* set and no mode: test, as before", () => {
    const [entry] = payuProviderEntries({ PAYU_MERCHANT_KEY: "jyt_key", PAYU_MERCHANT_SALT: "jyt_salt" })
    expect(entry.options.mode).toBe("test")
    expect(entry.options.partner_credentials_only).toBeUndefined()
  })

  it("JYT with no PAYU_* env: not registered, as before", () => {
    expect(payuProviderEntries({})).toEqual([])
    expect(payuProviderEntries({ JYT_INSTANCE_PROFILE: "full" })).toEqual([])
  })

  it("an instance with no PayU env: registered, partner-only, no account in config", () => {
    const entries = payuProviderEntries({ JYT_INSTANCE_PROFILE: "store", JYT_INSTANCE_AUDIENCE: "sila-api.jaalyantra.com" })
    expect(entries).toEqual([
      {
        resolve: "./src/modules/payu-payment",
        id: "payu",
        options: { mode: "test", auto_capture: true, partner_credentials_only: true },
      },
    ])
  })

  it("an instance that was handed JYT's PayU env anyway: the keys are ignored", () => {
    const [entry] = payuProviderEntries({
      JYT_INSTANCE_PROFILE: "store",
      PAYU_MERCHANT_KEY: "jyt_master_key",
      PAYU_MERCHANT_SALT: "jyt_master_salt",
    })
    expect(entry.options.partner_credentials_only).toBe(true)
    expect(JSON.stringify(entry)).not.toContain("jyt_master")
  })
})
