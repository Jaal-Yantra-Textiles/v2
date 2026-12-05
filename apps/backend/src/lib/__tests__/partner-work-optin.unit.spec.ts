import { acceptsPartnerWork } from "../partner-work-optin"

describe("acceptsPartnerWork (#2753 opt-in)", () => {
  it("an explicit OFF wins, even with rates on the card", () => {
    expect(acceptsPartnerWork(false, 5)).toBe(false)
  })

  it("an explicit ON holds even before any rate", () => {
    expect(acceptsPartnerWork(true, 0)).toBe(true)
  })

  it("never decided: on once there is a rate, off before", () => {
    expect(acceptsPartnerWork(null, 1)).toBe(true)
    expect(acceptsPartnerWork(undefined, 1)).toBe(true)
    expect(acceptsPartnerWork(null, 0)).toBe(false)
  })
})
