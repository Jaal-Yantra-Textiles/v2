import { replyToFor, UPDATES_FROM_EMAIL } from "../email-senders"

describe("email senders", () => {
  it("sends updates from the updates subdomain", () => {
    expect(UPDATES_FROM_EMAIL).toBe("updates@updates.jaalyantra.com")
  })
  it("replies go to hello@ unless the template names its own", () => {
    expect(replyToFor(undefined)).toBe("hello@jaalyantra.com")
    expect(replyToFor("  ")).toBe("hello@jaalyantra.com")
    expect(replyToFor("designs@jaalyantra.com")).toBe("designs@jaalyantra.com")
  })
})
