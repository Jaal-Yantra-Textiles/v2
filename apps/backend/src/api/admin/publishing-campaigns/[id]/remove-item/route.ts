import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { SOCIALS_MODULE } from "../../../../../modules/socials"
import SocialsService from "../../../../../modules/socials/service"
import { deleteSocialPostWorkflow } from "../../../../../workflows/socials/delete-social-post"

/**
 * POST /admin/publishing-campaigns/:id/remove-item
 * Body: { item_index: number, reason?: string }
 *
 * A published item was taken down after the fact (2026-12-02: a model asked
 * for her photos to come off Instagram). Works on a completed campaign. Marks
 * the item "removed" with the date and reason and deletes its social post.
 * Does NOT delete anything on Instagram or Facebook; that is done there.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const socialsService: SocialsService = req.scope.resolve(SOCIALS_MODULE)
  const { id } = req.params
  const { item_index, reason } = (req.body || {}) as { item_index?: number; reason?: string }

  if (typeof item_index !== "number" || !Number.isInteger(item_index) || item_index < 0) {
    return res.status(400).json({ error: "Valid item_index is required" })
  }

  const [campaign] = await socialsService.listPublishingCampaigns({ id })
  if (!campaign) {
    return res.status(404).json({ error: "Campaign not found" })
  }
  const items: any[] = Array.isArray((campaign as any).items) ? (campaign as any).items : []
  const item = items[item_index]
  if (!item) {
    return res.status(400).json({ error: "Item index out of range" })
  }
  if (item.status !== "published" && item.status !== "removed") {
    return res.status(400).json({
      error: `Only a published item can be removed (this one is ${item.status}). Skip a pending item instead.`,
    })
  }

  const cleanReason = typeof reason === "string" && reason.trim() ? reason.trim() : null
  let post_deleted = false

  if (item.social_post_id) {
    const [post] = await socialsService.listSocialPosts({ id: item.social_post_id })
    if (post) {
      // The delete marks this (and any other) campaign item removed.
      await deleteSocialPostWorkflow(req.scope).run({
        input: { id: item.social_post_id, reason: cleanReason },
      })
      post_deleted = true
    }
  }

  // No post to delete (already gone, or none was recorded): mark it here.
  if (!post_deleted && item.status !== "removed") {
    items[item_index] = {
      ...item,
      status: "removed",
      removed_at: new Date().toISOString(),
      removed_reason: cleanReason,
    }
    await socialsService.updatePublishingCampaigns({ id, items } as any)
  }

  const [updated] = await socialsService.listPublishingCampaigns({ id })
  return res.json({
    campaign: updated,
    post_deleted,
    message: `Item ${item_index} marked removed.`,
  })
}
