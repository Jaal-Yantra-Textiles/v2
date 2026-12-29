import { describe, expect, it } from "vitest"

import { campaignLimits, removeText } from "../utils/campaign-limits"

const now = new Date("2030-06-01T00:00:00Z")

describe("does a campaign hold its coupons back", () => {
  it.each([
    ["nothing set", {}, false],
    ["started already", { starts_at: "2030-01-01T00:00:00Z" }, false],
    ["not started yet", { starts_at: "2030-07-01T00:00:00Z" }, true],
    ["an end date to come", { ends_at: "2030-07-01T00:00:00Z" }, true],
    ["ended: the end date is what keeps them off", { ends_at: "2030-05-01T00:00:00Z" }, true],
    ["a budget with no cap", { budget: { limit: null } }, false],
    ["a budget", { budget: { limit: 5 } }, true],
    ["a budget of nothing", { budget: { limit: 0 } }, true],
  ])("%s", (_name, campaign, expected) => {
    expect(campaignLimits(campaign, now)).toBe(expected)
  })

  it("warns only when taking a coupon out sets it free", () => {
    expect(removeText({ budget: { limit: 5 } }, 1)).toMatch(/no limit/)
    expect(removeText({}, 2)).toBe("The 2 coupons keep working on your store as before.")
  })
})
