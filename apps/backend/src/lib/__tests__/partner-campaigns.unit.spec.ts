import { showCampaignIdentifier, storeCampaignIdentifier, storeIdentifierFilters, withPlainIdentifiers } from "../partner-campaign-identifier"
import { assertCampaignPromotions, assertPartnerOwnsCampaign, campaignLimits, presentCampaign } from "../partner-campaigns"
import { FENCE_ATTRIBUTE } from "../partner-promotions"

/** `query.graph` answered in order: each read the function makes takes the next row set. */
const container = (...answers: any[][]) => {
  let i = 0
  return { resolve: () => ({ graph: async () => ({ data: answers[i++] ?? [] }) }) } as any
}

describe("partner campaigns", () => {
  it("another partner's campaign, ours, or a deleted one reads as missing", async () => {
    await expect(assertPartnerOwnsCampaign(container([{ campaign_id: "c1" }], [{ id: "c1" }]), "p", "c1")).resolves.toBeUndefined()
    await expect(assertPartnerOwnsCampaign(container([{ campaign_id: "c1" }]), "p", "c2")).rejects.toThrow("was not found")
    await expect(assertPartnerOwnsCampaign(container([{ campaign_id: "c1" }], []), "p", "c1")).rejects.toThrow("was not found")
  })

  it("only the partner's coupons go in, and never out of a campaign of ours", async () => {
    const own = [{ promotion_id: "pr1" }]
    await expect(assertCampaignPromotions(container(own), "p", ["pr1", "pr2"])).rejects.toThrow("pr2")
    await expect(assertCampaignPromotions(container(own, []), "p", ["pr1"])).rejects.toThrow("pr1")
    await expect(assertCampaignPromotions(container(own, [{ id: "pr1", campaign_id: "ours" }], [{ campaign_id: "c1" }]), "p", ["pr1"])).rejects.toThrow("do not manage")
    await expect(assertCampaignPromotions(container(own, [{ id: "pr1", campaign_id: "c1" }], [{ campaign_id: "c1" }]), "p", ["pr1"])).resolves.toBeUndefined()
    await expect(assertCampaignPromotions(container(own, [{ id: "pr1", campaign_id: null }], []), "p", ["pr1"])).resolves.toBeUndefined()
  })

  it("shows only own coupons, without the store fence", () => {
    const seen = presentCampaign(
      { id: "c1", promotions: [{ id: "pr1", rules: [{ attribute: FENCE_ATTRIBUTE }] }, { id: "ours" }] },
      new Set(["pr1"])
    )
    expect(seen.promotions).toEqual([{ id: "pr1", rules: [] }])
    expect(presentCampaign({ id: "c1" } as any, new Set())).toEqual({ id: "c1" })
  })

  it("knows when a campaign holds its coupons back", () => {
    const now = new Date("2026-06-01")
    expect(campaignLimits({}, now)).toBe(false)
    expect(campaignLimits({ starts_at: "2026-01-01", budget: { limit: null } }, now)).toBe(false)
    expect(campaignLimits({ starts_at: "2026-07-01" }, now)).toBe(true)
    // Ended: the end date is what keeps the coupon off.
    expect(campaignLimits({ ends_at: "2026-01-01" }, now)).toBe(true)
    expect(campaignLimits({ budget: { limit: 0 } }, now)).toBe(true)
  })
})

describe("a campaign's hidden owner prefix", () => {
  it("goes on once on the way in and comes off on the way out", () => {
    const stored = storeCampaignIdentifier("p1", { campaign_identifier: "SUMMER", name: "x" })
    expect(stored).toEqual({ campaign_identifier: "p1::SUMMER", name: "x" })
    expect(showCampaignIdentifier("p1", stored).campaign_identifier).toBe("SUMMER")
    expect(storeCampaignIdentifier("p1", { name: "x" })).toEqual({ name: "x" })
    // Someone else's prefix is part of the name, and an old row without one reads as it is.
    expect(showCampaignIdentifier("p1", { campaign_identifier: "p2::SUMMER" }).campaign_identifier).toBe("p2::SUMMER")
    expect(showCampaignIdentifier("p1", { campaign_identifier: "OLD" }).campaign_identifier).toBe("OLD")
  })

  it("filters find the plain name, nested or not, and errors never quote the prefix", async () => {
    expect(storeIdentifierFilters("p1", { $or: [{ campaign_identifier: "A" }, { name: "B" }] })).toEqual({
      $or: [{ campaign_identifier: "p1::A" }, { name: "B" }],
    })
    await expect(
      withPlainIdentifiers("p1", async () => {
        throw new Error("Campaign with campaign_identifier: p1::SUMMER, already exists.")
      })
    ).rejects.toThrow("campaign_identifier: SUMMER, already exists.")
  })
})
