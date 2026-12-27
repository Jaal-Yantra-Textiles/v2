import { isPayuProviderId } from "../is-payu-provider"

describe("isPayuProviderId", () => {
  it("is true for PayU on JYT or partner keys, and PayU through the JYT link", () => {
    expect(isPayuProviderId("pp_payu_payu")).toBe(true)
    expect(isPayuProviderId("pp_jyt-link-payu_jyt-link-payu")).toBe(true)
  })
  it("is false for anything else", () => {
    for (const id of ["pp_stripe_stripe", "pp_system_default", "pp_stripe_stripe-au", "", null, undefined]) {
      expect(isPayuProviderId(id as any)).toBe(false)
    }
  })
})
