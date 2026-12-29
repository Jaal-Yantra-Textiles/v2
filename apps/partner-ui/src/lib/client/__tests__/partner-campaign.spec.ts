import { afterEach, describe, expect, it, vi } from "vitest"

import { sdk } from "../client"
import { partnerCampaign, toPartnerCampaignPath } from "../partner-campaign"

afterEach(() => vi.restoreAllMocks())

describe("partner campaign client", () => {
  it("rewrites campaign paths and nothing else", () => {
    expect(toPartnerCampaignPath("/admin/campaigns")).toBe("/partners/campaigns")
    expect(toPartnerCampaignPath("/admin/campaigns/c1/promotions")).toBe("/partners/campaigns/c1/promotions")
    expect(toPartnerCampaignPath("/admin/campaigns-old")).toBe("/admin/campaigns-old")
    expect(toPartnerCampaignPath("/admin/promotions")).toBe("/admin/promotions")
  })

  it("every method of the SDK's client lands on the partner routes", async () => {
    const fetch = vi.spyOn(sdk.client, "fetch").mockResolvedValue({} as any)
    await partnerCampaign.list()
    await partnerCampaign.retrieve("c1")
    await partnerCampaign.create({ name: "x", campaign_identifier: "x" } as any)
    await partnerCampaign.update("c1", { name: "y" })
    await partnerCampaign.delete("c1")
    await partnerCampaign.batchPromotions("c1", { add: ["p1"] })
    const paths = fetch.mock.calls.map(([p]) => String(p))
    expect(paths).toHaveLength(6)
    for (const p of paths) expect(p).toMatch(/^\/partners\/campaigns/)
  })
})
