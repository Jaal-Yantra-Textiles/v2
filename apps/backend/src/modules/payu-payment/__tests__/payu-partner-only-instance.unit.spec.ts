import PayUPaymentProviderService, { PAYU_NOT_SET_UP_MESSAGE } from "../service"

/**
 * #343 — PayU on a partner's dedicated instance. There is no fallback account
 * (JYT's master keys never go on an instance): the partner's own PayU account,
 * injected per session from partner_payment_config, or a clear refusal.
 */

process.env.ENCRYPTION_KEY =
  process.env.ENCRYPTION_KEY || Buffer.alloc(32, 7).toString("base64")

const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } as any

const instanceProvider = () =>
  new PayUPaymentProviderService({ logger } as any, {
    mode: "test",
    auto_capture: true,
    partner_credentials_only: true,
  } as any)

const jytProvider = () =>
  new PayUPaymentProviderService({ logger } as any, {
    merchant_key: "platform_key",
    merchant_salt: "platform_salt",
    mode: "test",
    auto_capture: true,
  })

const partnerContext = {
  payu_partner_id: "partner_sila",
  payu_merchant_key: "sila_key",
  payu_merchant_salt: "sila_salt",
  payu_mode: "live",
  email: "buyer@example.com",
} as any

describe("PayU on a dedicated instance (partner-only)", () => {
  it("registers without any merchant key or salt in config", () => {
    expect(() =>
      PayUPaymentProviderService.validateOptions({ partner_credentials_only: true, mode: "test" })
    ).not.toThrow()
  })

  it("JYT's config still needs its key and salt", () => {
    expect(() => PayUPaymentProviderService.validateOptions({ mode: "test" })).toThrow(
      "PayU merchant_key is required"
    )
    expect(() => PayUPaymentProviderService.validateOptions({ merchant_key: "k" })).toThrow(
      "PayU merchant_salt is required"
    )
  })

  it("refuses to open a session until the partner's own account exists", async () => {
    await expect(
      instanceProvider().initiatePayment({
        amount: 1000,
        currency_code: "inr",
        context: { email: "buyer@example.com" },
        data: { session_id: "payses_1" },
      } as any)
    ).rejects.toThrow(PAYU_NOT_SET_UP_MESSAGE)

    await expect(
      instanceProvider().initiatePayment({ amount: 1000, currency_code: "inr", data: {} } as any)
    ).rejects.toThrow(PAYU_NOT_SET_UP_MESSAGE)
  })

  it("opens a session on the partner's own account, salt sealed in the session", async () => {
    const out = await instanceProvider().initiatePayment({
      amount: 1000,
      currency_code: "inr",
      context: partnerContext,
      data: { session_id: "payses_1" },
    } as any)
    const data = out.data as any
    expect(data.key).toBe("sila_key")
    expect(data.payment_url).toBe("https://secure.payu.in/_payment")
    expect(data.partner_merchant_key).toBe("sila_key")
    expect(data.partner_merchant_salt_sealed?.encrypted).toBeTruthy()
    expect(JSON.stringify(data)).not.toContain("sila_salt")
  })

  it("verify and refund use the partner's account from the session; never a missing one", async () => {
    const p = instanceProvider()
    const out = await p.initiatePayment({
      amount: 1000,
      currency_code: "inr",
      context: partnerContext,
      data: {},
    } as any)
    const opts = (p as any).sessionOptions(out.data)
    expect(opts).toMatchObject({ merchant_key: "sila_key", merchant_salt: "sila_salt", mode: "live" })

    // A session without partner credentials (a buyer cannot add them: the
    // store route strips them) has no account to verify against.
    await expect(
      p.authorizePayment({ data: { txnid: "t1", mihpayid: "made_up", status: "success" } } as any)
    ).rejects.toThrow(PAYU_NOT_SET_UP_MESSAGE)
    await expect(
      p.refundPayment({ data: { mihpayid: "m1" }, amount: 10 } as any)
    ).rejects.toThrow(PAYU_NOT_SET_UP_MESSAGE)
  })

  it("a webhook with no account to check its hash against is refused, not thrown", async () => {
    const out = await instanceProvider().getWebhookActionAndData({
      data: { txnid: "t1", status: "success", hash: "abc", udf1: "payses_1" },
      rawData: "",
      headers: {},
    })
    expect(out).toEqual({ action: "not_supported" })
  })
})

describe("PayU on JYT: unchanged", () => {
  it("no partner context: JYT's own account, as before", async () => {
    const out = await jytProvider().initiatePayment({
      amount: 1000,
      currency_code: "inr",
      context: { email: "buyer@example.com" },
      data: {},
    } as any)
    const data = out.data as any
    expect(data.key).toBe("platform_key")
    expect(data.partner_merchant_key).toBeUndefined()
    expect(data.payment_url).toBe("https://test.payu.in/_payment")
  })

  it("a partner store's own account still wins when injected", async () => {
    const out = await jytProvider().initiatePayment({
      amount: 1000,
      currency_code: "inr",
      context: partnerContext,
      data: {},
    } as any)
    expect((out.data as any).key).toBe("sila_key")
  })
})
