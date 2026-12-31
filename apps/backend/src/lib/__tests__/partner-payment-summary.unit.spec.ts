import { stripeKeyMode, summarizePayments, type PaymentFacts } from "../partner-payment-summary"

const PAYU = { provider_id: "pp_payu_payu", credentials: { merchant_key: "mk_invented", merchant_salt: "salt_invented", mode: "live" } }
const TEST_PAYU = { ...PAYU, credentials: { ...PAYU.credentials, mode: "test" } }
const CONNECT = { provider_id: "pp_stripe_stripe", connect_account_id: "acct_invented", connect_charges_enabled: true }
const JYT = { STRIPE_API_KEY: "sk_live_invented1", PAYU_MERCHANT_KEY: "mk_jyt", PAYU_MERCHANT_SALT: "salt_jyt", PAYU_MODE: "live" }
const INSTANCE = { STRIPE_API_KEY: "sk_test_placeholder_tenant_shop" }

const run = (over: Partial<PaymentFacts> & { offers?: string[] } = {}) => {
  const { offers = [], ...rest } = over
  const out = summarizePayments({
    store: false,
    env: JYT,
    regions: [{ currency: "inr", countries: ["in"], providers: offers }],
    configs: [],
    link: null,
    courier: null,
    ...rest,
  })
  expect(JSON.stringify(out)).not.toMatch(/invented|mk_|salt|acct_|sk_/)
  return { ...out, lines: out.methods.map((m) => [m.name, m.owner, m.mode, m.reason].join("/")) }
}
const BOTH = ["pp_payu_payu", "pp_stripe_stripe"]

describe("who owns each way to pay", () => {
  it("own live PayU beside JYT's Stripe", () => {
    const s = run({ configs: [PAYU], offers: BOTH })
    expect(s.lines).toEqual(["PayU/own/live/", "Stripe/jyt/live/"])
    expect(s).toMatchObject({ mode: "own", status: "own", accounts: [{ name: "PayU", ready: true, mode: "live" }] })
    expect(s.accounts).toHaveLength(1)
  })

  it("own test PayU: checkout really uses it, so JYT's is not listed and it says test", () => {
    expect(run({ configs: [TEST_PAYU], offers: BOTH }).lines).toEqual(["PayU/own/test/test", "Stripe/jyt/live/"])
  })

  it("own PayU half saved: buyers pay JYT's meanwhile; on a dedicated server nobody can", () => {
    const half = { ...PAYU, credentials: { merchant_key: "mk_invented", mode: "live" } }
    expect(run({ configs: [half], offers: ["pp_payu_payu"] })).toMatchObject({
      status: "needs_attention", mode: "default", lines: ["PayU/own/live/unfinished", "PayU/jyt/live/"],
    })
    expect(run({ configs: [half], offers: ["pp_payu_payu"], store: true }).lines).toEqual(["PayU/own/live/unfinished"])
  })

  it("a salt sealed with a key this server lacks counts as unfinished", () => {
    const sealed = { encrypted: "AAAA", iv: "AAAA", authTag: "AAAA", keyVersion: 99 }
    const row = { ...PAYU, credentials: { merchant_key: "mk_invented", merchant_salt_sealed: sealed, mode: "live" } }
    expect(run({ configs: [row], offers: ["pp_payu_payu"] }).lines[0]).toBe("PayU/own/live/unfinished")
  })

  it("own PayU saved but no region offers it: said, not counted as taking payments", () => {
    expect(run({ configs: [PAYU], offers: ["pp_stripe_stripe"] })).toMatchObject({
      status: "needs_attention", mode: "default", lines: ["PayU/own/live/not_at_checkout", "Stripe/jyt/live/"],
    })
  })

  it("Stripe Connect: own only when it can charge and checkout uses it", () => {
    const offers = ["pp_stripe-connect_stripe-connect"]
    expect(run({ configs: [CONNECT], offers }).lines).toEqual(["Stripe/own/live/"])
    expect(run({ configs: [CONNECT], offers: ["pp_stripe_stripe"] }).lines).toEqual(["Stripe/own/live/not_at_checkout", "Stripe/jyt/live/"])
    const pending = { ...CONNECT, connect_charges_enabled: false }
    expect(run({ configs: [pending], offers: ["pp_stripe_stripe"] }).lines).toEqual(["Stripe/own/live/unfinished", "Stripe/jyt/live/"])
    // Never started, or disconnected: not theirs, and Connect alone then refuses the buyer.
    expect(run({ configs: [{ ...CONNECT, connect_account_id: null }], offers }).lines).toEqual([])
    expect(run({ configs: [{ ...pending, connect_status: "disconnected" }], offers })).toMatchObject({ lines: [], status: "not_set_up" })
    expect(run({ offers, env: { ...JYT, STRIPE_CONNECT_PLATFORM_FALLBACK: "true" } }).lines).toEqual(["Stripe/jyt/live/"])
  })

  it("dedicated, own PayU, no link: the stand-in Stripe key is never JYT's Stripe", () => {
    const s = run({ store: true, env: { ...INSTANCE, PAYU_MERCHANT_KEY: "mk_x", PAYU_MERCHANT_SALT: "s" }, configs: [TEST_PAYU], offers: BOTH })
    expect(s.lines).toEqual(["PayU/own/test/test"])
    expect(run({ store: true, env: INSTANCE, offers: BOTH })).toMatchObject({ lines: [], status: "not_set_up" })
  })

  it("dedicated with the link: whose account JYT says, and nothing claimed when JYT is silent", () => {
    const base = { store: true, env: INSTANCE, offers: ["pp_jyt-link-payu_jyt-link-payu"] }
    expect(run({ ...base, link: { merchant: "jyt", mode: "live" } })).toMatchObject({ lines: ["PayU/jyt/live/"], status: "default" })
    expect(run({ ...base, link: { merchant: "partner", mode: "live" } })).toMatchObject({ lines: ["PayU/own/live/"], status: "own" })
    const silent = run(base)
    expect(silent.lines).toEqual(["PayU/jyt//no_answer"])
    expect(silent.methods[0].ready).toBe(false)
    // The link is there but no region offers it: buyers can't use it.
    expect(run({ ...base, offers: [], link: { merchant: "jyt", mode: "live" } }).status).toBe("not_set_up")
  })

  it("cash: rupees, India and a courier that can collect; never a card method", () => {
    const courier = { owner: "jyt" as const }
    const offers = ["pp_system_default"]
    expect(run({ offers, courier }).lines).toEqual(["Cash on delivery/jyt//"])
    expect(run({ offers }).lines).toEqual([])
    const silent = run({ store: true, env: INSTANCE, offers, courier: { ...courier, reason: "no_answer" } })
    expect(silent.lines).toEqual(["Cash on delivery/jyt//no_answer"])
    expect(silent.methods[0].ready).toBe(false)
    expect(run({ offers, courier, env: { ...JYT, COD_COURIER_MAX_ORDER_TOTAL_INR: "0" } }).lines).toEqual([])
    expect(run({ courier, regions: [{ currency: "eur", countries: ["fr"], providers: offers }] }).lines).toEqual([])
  })

  it("the same method in two regions is one line; JYT's Australian Stripe needs its own key", () => {
    const regions = [
      { currency: "inr", countries: ["in"], providers: ["pp_stripe_stripe"] },
      { currency: "aud", countries: ["au"], providers: ["pp_stripe_stripe-au"] },
    ]
    expect(run({ regions, env: { ...JYT, STRIPE_AU_KEY: "sk_live_invented2" } }).lines).toEqual(["Stripe/jyt/live/"])
    expect(run({ regions: [regions[1]] }).lines).toEqual([])
  })

  it("only a key that looks real counts", () => {
    expect([undefined, "", "sk_test_", INSTANCE.STRIPE_API_KEY, "whatever"].map(stripeKeyMode)).toEqual([null, null, null, null, null])
    expect([stripeKeyMode("sk_test_abc"), stripeKeyMode("rk_live_abc")]).toEqual(["test", "live"])
  })
})
