/**
 * A published campaign post can be taken down after the fact (a model asks
 * for her photos to come off Instagram, 2026-12-02). The campaign and the
 * social post must agree on that, from either side:
 *
 *  - remove the item from the campaign → its post is deleted too
 *  - delete the post                   → its campaign item reads "removed"
 *
 * Neither side calls Instagram or Facebook: taking the public post down is
 * done on the platform, this records it.
 */
import type SocialsService from "../service"

export type CampaignItemRemoval = {
  campaign_id: string
  position: number
}

/**
 * Mark every campaign item that points at `socialPostId` as removed.
 * Idempotent: an item already removed keeps its first date and reason.
 */
export async function markCampaignItemsRemovedForPost(
  socials: SocialsService,
  socialPostId: string,
  reason?: string | null,
  now: Date = new Date()
): Promise<CampaignItemRemoval[]> {
  // items is a JSON column, so filter in code. Campaigns are few (tens).
  const campaigns = (await socials.listPublishingCampaigns({})) as any[]
  const touched: CampaignItemRemoval[] = []

  for (const campaign of campaigns) {
    const items: any[] = Array.isArray(campaign.items) ? campaign.items : []
    let changed = false
    const next = items.map((item) => {
      if (item?.social_post_id !== socialPostId || item.status === "removed") return item
      changed = true
      touched.push({ campaign_id: campaign.id, position: item.position })
      return {
        ...item,
        status: "removed",
        removed_at: now.toISOString(),
        removed_reason: reason || null,
      }
    })
    if (changed) {
      await socials.updatePublishingCampaigns({ id: campaign.id, items: next } as any)
    }
  }
  return touched
}
