import { remainingFor, validateOffer, type GrantPartnerBillingOfferInput } from "../grant-partner-billing-offer"

const base: GrantPartnerBillingOfferInput = {
  partner_id: "p1",
  kind: "free_plan_months",
  value: 2,
  reason: "10 production runs",
}

describe("grant-partner-billing-offer (#2732)", () => {
  it("accepts the 10-runs → 2 free months offer and counts 2 months", () => {
    expect(() => validateOffer(base)).not.toThrow()
    expect(remainingFor(base)).toBe(2)
  })

  it("refuses an offer with no reason, a bad value or an unknown kind", () => {
    expect(() => validateOffer({ ...base, reason: " " })).toThrow(/reason/)
    expect(() => validateOffer({ ...base, value: 0 })).toThrow(/positive/)
    expect(() => validateOffer({ ...base, value: 1.5 })).toThrow(/whole number/)
    expect(() => validateOffer({ ...base, value: 36 })).toThrow(/at most 24/)
    expect(() => validateOffer({ ...base, kind: "fees_percent_off", value: 120 })).toThrow(/at most 100/)
    expect(() => validateOffer({ ...base, kind: "bogus" as any })).toThrow(/unknown/)
  })

  it("% off lasts the bills asked for, or until expiry; fixed off is used once", () => {
    expect(remainingFor({ ...base, kind: "fees_percent_off", value: 50, bills: 3 })).toBe(3)
    expect(remainingFor({ ...base, kind: "fees_percent_off", value: 50 })).toBeNull()
    expect(remainingFor({ ...base, kind: "fixed_off", value: 500 })).toBe(1)
  })
})
