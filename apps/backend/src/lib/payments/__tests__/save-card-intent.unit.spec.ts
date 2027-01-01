import {
  saveCardSessionData,
  savesCardPerMethod,
  shouldSaveCardForLater,
} from "../save-card-intent"
import { planCartCollection } from "../deposit-collection"

/**
 * The card is kept only when a balance follows (#1792 tail).
 *
 * These are cheap because the decision was deliberately made pure — the
 * expensive half (does Stripe actually reuse the card?) was proven against
 * Stripe test mode: with a customer the balance charged off-session and
 * returned `succeeded`; without one it failed at
 * "you must attach it to a Customer first".
 */
describe("shouldSaveCardForLater", () => {
  it("keeps the card on a deposit — a balance is still owed", () => {
    expect(shouldSaveCardForLater({ basis: "deposit" })).toBe(true)
  })

  it("does NOT keep the card on a full payment — nothing is left to charge", () => {
    expect(shouldSaveCardForLater({ basis: "full" })).toBe(false)
  })

  it("does NOT keep the card when the plan refuses", () => {
    expect(shouldSaveCardForLater({ basis: "refuse" })).toBe(false)
  })
})

describe("saveCardSessionData", () => {
  it("asks Stripe for off-session reuse on a deposit", () => {
    expect(saveCardSessionData({ basis: "deposit" })).toEqual({
      setup_future_usage: "off_session",
    })
  })

  /**
   * 🔴 The key must be ABSENT, not present-and-undefined.
   *
   * `stripe-base.js` forwards `extra?.setup_future_usage` straight into the
   * PaymentIntent request, so an explicit `undefined` is still a key on the
   * object. Asserting `toEqual({})` alone would pass for
   * `{ setup_future_usage: undefined }`, so the key list is checked directly.
   */
  it("sends no key at all when the card should not be kept", () => {
    const data = saveCardSessionData({ basis: "full" })
    expect(Object.keys(data)).toEqual([])
    expect("setup_future_usage" in data).toBe(false)
  })
})

/**
 * Afterpay on an Australian deposit.
 *
 * Stripe drops every method that cannot be saved as soon as the intent carries
 * a top-level `setup_future_usage`, and Afterpay cannot be saved. A deposit cart
 * sent that flag, so an AUD buyer paying a deposit was offered a card only.
 * On the Australian account in AUD the card is now asked for under
 * `payment_method_options.card`, which Stripe applies to card payments alone.
 */
describe("Afterpay stays on offer for an Australian deposit", () => {
  const AU = "pp_stripe_stripe-au"
  const MAIN = "pp_stripe_stripe"
  const CONNECT = "pp_stripe-connect_stripe-connect"
  const DEPOSIT = { basis: "deposit" as const }
  const PER_CARD = {
    payment_method_options: { card: { setup_future_usage: "off_session" } },
  }
  const TOP_LEVEL = { setup_future_usage: "off_session" }

  it("keeps the card per method on the Australian account in AUD", () => {
    const data = saveCardSessionData(DEPOSIT, { providerId: AU, currencyCode: "aud" })
    expect(data).toEqual(PER_CARD)
    // The top-level key is what hides Afterpay: it must not be there at all.
    expect("setup_future_usage" in data).toBe(false)
  })

  it("reads the currency whatever its case", () => {
    expect(
      saveCardSessionData(DEPOSIT, { providerId: AU, currencyCode: "AUD" })
    ).toEqual(PER_CARD)
  })

  it("leaves every other account as it was, AUD or not", () => {
    for (const providerId of [MAIN, CONNECT, "pp_payu_payu", undefined, null]) {
      expect(
        saveCardSessionData(DEPOSIT, { providerId, currencyCode: "aud" })
      ).toEqual(TOP_LEVEL)
    }
  })

  it("leaves the Australian account as it was outside AUD", () => {
    for (const currencyCode of ["eur", "usd", "nzd", "inr", "", undefined, null]) {
      expect(
        saveCardSessionData(DEPOSIT, { providerId: AU, currencyCode })
      ).toEqual(TOP_LEVEL)
    }
  })

  it("sends the top-level flag when the caller names no session", () => {
    expect(saveCardSessionData(DEPOSIT)).toEqual(TOP_LEVEL)
  })

  it("sends nothing on a full payment, whichever account", () => {
    for (const basis of ["full", "refuse"] as const) {
      expect(
        Object.keys(saveCardSessionData({ basis }, { providerId: AU, currencyCode: "aud" }))
      ).toEqual([])
    }
  })

  it("only the Australian account in AUD is per method", () => {
    expect(savesCardPerMethod({ providerId: AU, currencyCode: "aud" })).toBe(true)
    expect(savesCardPerMethod({ providerId: MAIN, currencyCode: "aud" })).toBe(false)
    expect(savesCardPerMethod({ providerId: AU, currencyCode: "eur" })).toBe(false)
    expect(savesCardPerMethod()).toBe(false)
  })

  /**
   * The whole case in one go: an A$1,200 design order on a 70% deposit. The
   * session is for A$840 (so Afterpay splits A$840, not A$1,200) and nothing
   * on it hides Afterpay.
   */
  it("A$1,200 order, 70% deposit: A$840 is charged and Afterpay is not hidden", () => {
    const plan = planCartCollection({
      cartTotal: 1200,
      cartCurrency: "aud",
      schedule: {
        id: "01FAKESCHEDULE",
        source_type: "manual",
        deposit_pct: 70,
        deposit_status: "pending",
        currency_code: "aud",
      },
    })
    expect(plan).toMatchObject({ basis: "deposit", amount: 840 })
    const data = saveCardSessionData(plan, { providerId: AU, currencyCode: "aud" })
    expect("setup_future_usage" in data).toBe(false)
    expect(data).toEqual(PER_CARD)
  })
})

/**
 * The other half: what our `data` becomes on the PaymentIntent request.
 *
 * The stock provider is the one that talks to Stripe, so this reads ITS code
 * (the installed version) and not a copy of it. If an upgrade stops forwarding
 * `payment_method_options`, the card would silently stop being kept; if it
 * starts adding a top-level `setup_future_usage` of its own, Afterpay would
 * silently disappear again. Either way this goes red.
 */
describe("the stock Stripe provider forwards the per-method form", () => {
  /**
   * Reached the way medusa-config reaches it (`@medusajs/medusa/payment-stripe`),
   * and the service picked is the one registered as `stripe` / `stripe-au`.
   */
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const StripeService = require("@medusajs/medusa/payment-stripe").default.services.find(
    (service: { identifier?: string }) => service.identifier === "stripe"
  )

  /** The provider as prod registers `stripe-au`: automatic methods, capture at once. */
  const asAuProvider = Object.assign(Object.create(StripeService.prototype), {
    options_: { automaticPaymentMethods: true, capture: true },
  })
  const intentParams = (data: Record<string, unknown>) =>
    asAuProvider.normalizePaymentIntentParameters(data)

  it("AUD deposit on the Australian account: card kept per method, nothing top-level", () => {
    const params = intentParams(
      saveCardSessionData(
        { basis: "deposit" },
        { providerId: "pp_stripe_stripe-au", currencyCode: "aud" }
      )
    )
    expect(params.setup_future_usage).toBeUndefined()
    expect(params.payment_method_options).toEqual({
      card: { setup_future_usage: "off_session" },
    })
    // What Afterpay needs besides: Stripe picks the methods, and the charge is
    // taken at once (Afterpay has no long hold).
    expect(params.automatic_payment_methods).toEqual({ enabled: true })
    expect(params.capture_method).toBe("automatic")
  })

  it("a deposit anywhere else still sends the top-level flag", () => {
    const params = intentParams(
      saveCardSessionData(
        { basis: "deposit" },
        { providerId: "pp_stripe_stripe", currencyCode: "eur" }
      )
    )
    expect(params.setup_future_usage).toBe("off_session")
    expect(params.payment_method_options).toBeUndefined()
  })
})
