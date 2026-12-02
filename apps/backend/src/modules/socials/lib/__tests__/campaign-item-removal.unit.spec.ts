/**
 * A taken-down post and its campaign item agree (2026-12-02).
 * Run: TEST_TYPE=unit npx jest --testPathPattern="campaign-item-removal"
 */
import { markCampaignItemsRemovedForPost } from "../campaign-item-removal"

const fakeSocials = (campaigns: any[]) => {
  const updates: any[] = []
  return {
    updates,
    listPublishingCampaigns: async () => campaigns,
    updatePublishingCampaigns: async (data: any) => {
      updates.push(data)
      const c = campaigns.find((x) => x.id === data.id)
      if (c) c.items = data.items
      return c
    },
  } as any
}

const campaign = (): { id: string; items: any[] } => ({
  id: "camp_1",
  items: [
    { position: 0, status: "published", social_post_id: "post_a" },
    { position: 1, status: "published", social_post_id: "post_robe" },
    { position: 2, status: "pending" },
  ],
})

describe("markCampaignItemsRemovedForPost", () => {
  const now = new Date("2026-12-02T13:00:00Z")

  it("marks only the item that published the post, with date and reason", async () => {
    const c = campaign()
    const socials = fakeSocials([c, { id: "camp_2", items: [{ position: 0, status: "published", social_post_id: "post_x" }] }])
    const touched = await markCampaignItemsRemovedForPost(socials, "post_robe", "Model asked", now)

    expect(touched).toEqual([{ campaign_id: "camp_1", position: 1 }])
    expect(c.items[1]).toEqual({
      position: 1, status: "removed", social_post_id: "post_robe",
      removed_at: "2026-12-02T13:00:00.000Z", removed_reason: "Model asked",
    })
    expect(c.items[0].status).toBe("published")
    expect(c.items[2].status).toBe("pending")
    expect(socials.updates).toHaveLength(1) // camp_2 untouched
  })

  it("is idempotent: a second call keeps the first date and reason", async () => {
    const c = campaign()
    const socials = fakeSocials([c])
    await markCampaignItemsRemovedForPost(socials, "post_robe", "first", now)
    const again = await markCampaignItemsRemovedForPost(socials, "post_robe", "second", new Date())
    expect(again).toEqual([])
    expect(c.items[1].removed_reason).toBe("first")
    expect(socials.updates).toHaveLength(1)
  })

  it("does nothing for a post no campaign published", async () => {
    const socials = fakeSocials([campaign()])
    expect(await markCampaignItemsRemovedForPost(socials, "post_manual", null, now)).toEqual([])
    expect(socials.updates).toHaveLength(0)
  })
})
