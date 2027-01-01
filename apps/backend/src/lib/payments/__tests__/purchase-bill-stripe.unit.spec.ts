import { CARD_WORDS, cardQuote, intentMismatch, minorUnitsPerUnit, stripeAccountFor } from "../purchase-bill-stripe"

const rate = (r: number) => ({ rate: r, date: "2026-12-31", source: "ECB reference rate (frankfurter.app)" })

describe("a rupee bill paid by card in the partner's currency: the pure rules", () => {
  describe("cardQuote", () => {
    it("converts the whole payment once, to the cent, and keeps the rate and its day", () => {
      expect(cardQuote(4800, "AUD", rate(0.018))).toEqual({
        amount_inr: 4800,
        charge_currency: "aud",
        charged_amount: 86.4,
        charged_minor: 8640,
        fx_rate: 0.018,
        fx_rate_date: "2026-12-31",
        fx_source: "ECB reference rate (frankfurter.app)",
      })
    })

    it("rounds half up to the smallest unit", () => {
      // 1000 × 0.011005 = 11.005 → 11.01; 1000 × 0.011004 = 11.004 → 11.00
      expect(cardQuote(1000, "eur", rate(0.011005)).charged_minor).toBe(1101)
      expect(cardQuote(1000, "eur", rate(0.011004)).charged_minor).toBe(1100)
      // 100.5 cents exactly
      expect(cardQuote(201, "usd", rate(0.005)).charged_minor).toBe(101)
    })

    it("charges whole units in a currency without cents", () => {
      expect(minorUnitsPerUnit("jpy")).toBe(1)
      expect(cardQuote(4800, "jpy", rate(1.8349))).toMatchObject({ charged_minor: 8808, charged_amount: 8808 })
    })

    it("refuses with no rate, never falls back to one", () => {
      for (const r of [rate(0), rate(NaN), { rate: 0.018, date: "", source: "x" }, undefined as any]) {
        expect(() => cardQuote(4800, "aud", r)).toThrow(CARD_WORDS.no_rate)
      }
    })

    it("refuses rupees, junk currencies and three-decimal currencies", () => {
      for (const c of ["inr", "INR", "", "au", "audd", "kwd"]) {
        expect(() => cardQuote(4800, c, rate(0.018))).toThrow(CARD_WORDS.rupee_store)
      }
    })

    it("refuses an amount under Stripe's floor", () => {
      expect(() => cardQuote(20, "aud", rate(0.018))).toThrow(CARD_WORDS.too_small)
      expect(cardQuote(28, "aud", rate(0.018)).charged_minor).toBe(50)
    })
  })

  describe("stripeAccountFor", () => {
    const env = { STRIPE_API_KEY: "sk_test_main", STRIPE_AU_KEY: "sk_test_au" }
    it("sends AUD to the Australian account and everything else to the main one", () => {
      expect(stripeAccountFor("aud", env)).toEqual({ account: "au", key: "sk_test_au" })
      expect(stripeAccountFor("AUD", env)).toEqual({ account: "au", key: "sk_test_au" })
      expect(stripeAccountFor("eur", env)).toEqual({ account: "main", key: "sk_test_main" })
    })
    it("uses the main account for AUD when the Australian one is not set up, and nothing when neither is", () => {
      expect(stripeAccountFor("aud", { STRIPE_API_KEY: "sk_test_main" })).toEqual({ account: "main", key: "sk_test_main" })
      expect(stripeAccountFor("eur", {})).toBeNull()
    })
  })

  describe("intentMismatch", () => {
    const payment = { id: "pbpay_01FAKE", provider: "stripe", charge_currency: "aud", charged_amount: 86.4 }
    const intent = { status: "succeeded", currency: "aud", amount_received: 8640, metadata: { purchase_bill_payment_id: "pbpay_01FAKE" } }

    it("accepts exactly the frozen quote", () => {
      expect(intentMismatch(payment, intent)).toBeNull()
    })
    it("refuses a cent less, a cent more, another currency, another payment, an unfinished intent, a rupee-link payment", () => {
      expect(intentMismatch(payment, { ...intent, amount_received: 8639 })).toBe("wrong_amount")
      expect(intentMismatch(payment, { ...intent, amount_received: 8641 })).toBe("wrong_amount")
      expect(intentMismatch(payment, { ...intent, currency: "usd" })).toBe("wrong_currency")
      expect(intentMismatch(payment, { ...intent, metadata: { purchase_bill_payment_id: "pbpay_01FAKEOTHER" } })).toBe("intent_for_something_else")
      expect(intentMismatch(payment, { ...intent, metadata: null })).toBe("intent_for_something_else")
      expect(intentMismatch(payment, { ...intent, status: "processing" })).toBe("not_succeeded")
      expect(intentMismatch({ ...payment, provider: "payu" }, intent)).toBe("not_a_card_payment")
    })
  })
})
