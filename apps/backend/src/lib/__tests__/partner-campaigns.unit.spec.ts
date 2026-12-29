import { assertCampaignPromotions, assertPartnerOwnsCampaign, presentCampaign } from "../partner-campaigns"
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
})
