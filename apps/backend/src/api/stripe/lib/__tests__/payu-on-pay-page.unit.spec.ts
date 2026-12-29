import { paymentLinkOrigin } from "../../../../lib/payments/payment-link-origin"
import { stripReservedPayuSessionKeys } from "../../../../lib/payments/payu-session-reserved-keys"
import { isPayuUrl, payuRedirectHtml } from "../collection-page"
import { buildStripePaymentPageHtml } from "../payment-page"

const PAYU = "/stripe/pay/collection/pay_col_1/payu"

describe("PayU on the hosted payment page", () => {
  it("PayU only: one button, nothing of Stripe's", () => {
    const html = buildStripePaymentPageHtml({ state: "pay", payuAction: PAYU, amountLabel: "₹1,000.00" })
    expect(html).toContain(`action="${PAYU}"`)
    expect(html).toContain("Pay ₹1,000.00 with PayU")
    expect(html).not.toContain("stripe.com")
    expect(html).not.toContain("payment-element\"")
  })

  it("both: the card form and PayU; Stripe only: no PayU", () => {
    const stripe = { state: "pay" as const, publishableKey: "pk", clientSecret: "cs" }
    const both = buildStripePaymentPageHtml({ ...stripe, payuAction: PAYU })
    expect(both).toContain("payment-form")
    expect(both).toContain("with PayU")
    expect(buildStripePaymentPageHtml(stripe)).not.toContain("with PayU")
  })

  it("a paid or closed link offers no way to pay", () => {
    for (const state of ["paid", "unavailable"] as const) {
      expect(buildStripePaymentPageHtml({ state, payuAction: PAYU })).not.toContain("<form")
    }
  })

  it("what the buyer typed cannot break out of the form sent to PayU", () => {
    const html = payuRedirectHtml("https://test.payu.in/_payment", { firstname: `"><script>alert(1)</script>`, amount: "10.00" })
    expect(html).not.toContain("<script>alert")
    expect(html).toContain("&quot;&gt;&lt;script&gt;")
  })

  it("the buyer is only ever sent to PayU", () => {
    expect(["https://secure.payu.in/_payment", "https://test.payu.in/_payment"].map(isPayuUrl)).toEqual([true, true])
    expect(
      ["http://secure.payu.in/_payment", "https://payu.in.evil.test/", "https://notpayu.in/", "undefined", "javascript:alert(1)"].map(isPayuUrl)
    ).toEqual([false, false, false, false, false])
  })

  it("a buyer cannot say whose account took the money", () => {
    expect(stripReservedPayuSessionKeys({ collected_by: "seller", note: "x" })).toEqual({ note: "x" })
  })
})

describe("where a payment link opens", () => {
  const KEYS = ["MEDUSA_STOREFRONT_URL", "MEDUSA_BACKEND_URL", "JYT_INSTANCE_PROFILE"]
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]))
  beforeEach(() => KEYS.forEach((k) => delete process.env[k]))
  afterAll(() => KEYS.forEach((k) => (saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]))))

  it("on JYT's storefront; on a dedicated server, that server's own page", () => {
    expect(paymentLinkOrigin()).toEqual({ origin: "https://cicilabel.com", hosted: false })
    Object.assign(process.env, { JYT_INSTANCE_PROFILE: "store", MEDUSA_BACKEND_URL: "https://shop-api.example.com/" })
    expect(paymentLinkOrigin()).toEqual({ origin: "https://shop-api.example.com", hosted: true })
    process.env.MEDUSA_STOREFRONT_URL = "https://shop.example.com"
    expect(paymentLinkOrigin()).toEqual({ origin: "https://shop.example.com", hosted: false })
  })
})
