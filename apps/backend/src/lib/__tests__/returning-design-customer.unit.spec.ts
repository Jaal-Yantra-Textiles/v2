import { hadEarlierWelcome, pickWelcomeTemplate } from "../returning-design-customer"

describe("welcome email for a returning design customer", () => {
  it("first-time customer: nothing sent before → full how-it-works welcome", () => {
    expect(hadEarlierWelcome({ notices: [], excludeIds: [], loggedWelcomes: 0 })).toBe(false)
    expect(pickWelcomeTemplate({ hadWelcome: false, welcomeBackExists: true })).toBe("design-assigned")
  })

  it("the notices being sent right now do not count as an earlier welcome", () => {
    const now = [{ id: "dn_1", sent_at: new Date() }, { id: "dn_2", sent_at: new Date() }]
    expect(hadEarlierWelcome({ notices: now, excludeIds: ["dn_1", "dn_2"], loggedWelcomes: 0 })).toBe(false)
  })

  it("an earlier SENT welcome (queue) makes them returning; an unsent one does not", () => {
    expect(
      hadEarlierWelcome({ notices: [{ id: "old", sent_at: "2026-12-05" }], excludeIds: ["new"], loggedWelcomes: 0 })
    ).toBe(true)
    expect(
      hadEarlierWelcome({ notices: [{ id: "old", sent_at: null }], excludeIds: ["new"], loggedWelcomes: 0 })
    ).toBe(false)
  })

  it("a welcome in the email log from before the queue also counts", () => {
    expect(hadEarlierWelcome({ notices: [], excludeIds: [], loggedWelcomes: 1 })).toBe(true)
  })

  it("returning → short welcome-back, but only if that template exists", () => {
    expect(pickWelcomeTemplate({ hadWelcome: true, welcomeBackExists: true })).toBe("design-assigned-returning")
    expect(pickWelcomeTemplate({ hadWelcome: true, welcomeBackExists: false })).toBe("design-assigned")
  })
})
