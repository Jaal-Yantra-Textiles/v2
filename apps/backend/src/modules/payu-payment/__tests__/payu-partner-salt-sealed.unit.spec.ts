import PayUPaymentProviderService from "../service"
import { sealSecret } from "../../../lib/secrets/secret-box"

/**
 * #2717 — payment-session `data` is sent to the buyer's browser (the
 * storefront reads cart.payment_collection.payment_sessions[].data to build
 * the PayU form). A partner's own PayU salt used to sit in it as plaintext,
 * so anyone checking out on that partner's store could read it. It now
 * travels sealed and only the server can open it.
 */

process.env.ENCRYPTION_KEY =
  process.env.ENCRYPTION_KEY || Buffer.alloc(32, 7).toString("base64")

const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } as any

const provider = () =>
  new PayUPaymentProviderService({ logger } as any, {
    merchant_key: "platform_key",
    merchant_salt: "platform_salt",
    mode: "test",
    auto_capture: true,
  })

const PARTNER_SALT = "partner_salt_very_secret"

const partnerContext = {
  payu_partner_id: "partner_1",
  payu_merchant_key: "partner_key",
  payu_merchant_salt: PARTNER_SALT,
  payu_mode: "live",
  email: "buyer@example.com",
} as any

describe("PayU session data never carries a partner's plaintext salt", () => {
  it("initiate: data has the salt sealed, not readable", async () => {
    const out = await provider().initiatePayment({
      amount: 1050,
      currency_code: "inr",
      context: partnerContext,
      data: { session_id: "payses_1" },
    } as any)

    const json = JSON.stringify(out.data)
    expect(json).not.toContain(PARTNER_SALT)
    expect((out.data as any).partner_merchant_salt).toBeUndefined()
    expect((out.data as any).partner_merchant_salt_sealed?.encrypted).toBeTruthy()
    // the form still gets the (public) merchant key and a hash
    expect((out.data as any).key).toBe("partner_key")
    expect((out.data as any).hash).toBeTruthy()
  })

  it("the server opens the sealed salt from session data", async () => {
    const p = provider()
    const out = await p.initiatePayment({
      amount: 1050,
      currency_code: "inr",
      context: partnerContext,
      data: {},
    } as any)

    const opts = (p as any).resolveFromSessionData(out.data)
    expect(opts.merchant_key).toBe("partner_key")
    expect(opts.merchant_salt).toBe(PARTNER_SALT)
    expect(opts.mode).toBe("live")
  })

  it("a session from before sealing (plaintext salt) still works", () => {
    const opts = (provider() as any).resolveFromSessionData({
      partner_merchant_key: "partner_key",
      partner_merchant_salt: "legacy_salt",
    })
    expect(opts.merchant_salt).toBe("legacy_salt")
  })

  it("a tampered sealed salt is refused, not used", () => {
    const sealed = sealSecret(PARTNER_SALT)
    const opts = (provider() as any).resolveFromSessionData({
      partner_merchant_key: "partner_key",
      partner_merchant_salt_sealed: { ...sealed, authTag: Buffer.alloc(16).toString("base64") },
    })
    expect(opts).toBeNull()
  })

  it("platform-credential sessions carry no partner fields at all", async () => {
    const out = await provider().initiatePayment({
      amount: 500,
      currency_code: "inr",
      context: { email: "b@example.com" },
      data: {},
    } as any)
    expect(JSON.stringify(out.data)).not.toContain("platform_salt")
    expect((out.data as any).partner_merchant_salt_sealed).toBeUndefined()
  })
})
