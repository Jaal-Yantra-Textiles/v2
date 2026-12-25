/**
 * #343 — PayU registration. JYT: exactly as before (only with PAYU_MERCHANT_KEY).
 * A dedicated instance: always, partner-only, and never with JYT's keys.
 */
import { payuProviderOptions } from "../payu-provider-config"

describe("payuProviderOptions", () => {
  it("JYT with PAYU_* set: the same options medusa-config.prod.ts always passed", () => {
    expect(
      payuProviderOptions({ PAYU_MERCHANT_KEY: "jyt_key", PAYU_MERCHANT_SALT: "jyt_salt", PAYU_MODE: "live" })
    ).toEqual({ merchant_key: "jyt_key", merchant_salt: "jyt_salt", mode: "live", auto_capture: true })
  })

  it("JYT with PAYU_* set and no mode: test, as before", () => {
    const opts = payuProviderOptions({ PAYU_MERCHANT_KEY: "jyt_key", PAYU_MERCHANT_SALT: "jyt_salt" })
    expect(opts?.mode).toBe("test")
    expect(opts?.partner_credentials_only).toBeUndefined()
  })

  it("JYT with no PAYU_* env: not registered, as before", () => {
    expect(payuProviderOptions({})).toBeNull()
    expect(payuProviderOptions({ JYT_INSTANCE_PROFILE: "full" })).toBeNull()
  })

  it("an instance with no PayU env: registered, partner-only, no account in config", () => {
    expect(
      payuProviderOptions({ JYT_INSTANCE_PROFILE: "store", JYT_INSTANCE_AUDIENCE: "sila-api.jaalyantra.com" })
    ).toEqual({ mode: "test", auto_capture: true, partner_credentials_only: true })
  })

  it("an instance that was handed JYT's PayU env anyway: the keys are ignored", () => {
    const opts = payuProviderOptions({
      JYT_INSTANCE_PROFILE: "store",
      PAYU_MERCHANT_KEY: "jyt_master_key",
      PAYU_MERCHANT_SALT: "jyt_master_salt",
    })
    expect(opts?.partner_credentials_only).toBe(true)
    expect(JSON.stringify(opts)).not.toContain("jyt_master")
  })
})
