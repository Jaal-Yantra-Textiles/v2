import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createPromotionsWorkflow, deleteCampaignsWorkflow, deletePromotionsWorkflow } from "@medusajs/medusa/core-flows"
import { refetchPromotion } from "@medusajs/medusa/api/admin/promotions/helpers"

import { PARTNER_MODULE } from "../../../modules/partner"
import {
  fencePromotionCreate,
  listPartnerPromotionIds,
  listStoreProductIds,
  presentPromotion,
} from "../../../lib/partner-promotions"
import { storeCampaignIdentifier, withPlainIdentifiers } from "../../../lib/partner-campaign-identifier"
import { linkCampaignToPartner, listPartnerCampaignIds } from "../../../lib/partner-campaigns"
import { getPartnerSalesChannelId } from "../helpers"
import { partnerIdOf } from "./helpers"

/** GET /partners/promotions — the partner's own coupons. */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partnerId = partnerIdOf(req)
  const ids = await listPartnerPromotionIds(req.scope, partnerId)
  const { take = 20, skip = 0 } = (req.queryConfig?.pagination || {}) as any
  if (!ids.length) return res.json({ promotions: [], count: 0, offset: skip, limit: take })

  // Whatever id filter the caller sent is narrowed to their own; never widened.
  const asked = (req.filterableFields as any)?.id
  const askedIds = asked == null ? null : (Array.isArray(asked) ? asked : [asked]).map(String)
  const scoped = askedIds ? ids.filter((id) => askedIds.includes(id)) : ids
  if (!scoped.length) return res.json({ promotions: [], count: 0, offset: skip, limit: take })

  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data, metadata } = await query.graph({
    entity: "promotion",
    fields: req.queryConfig.fields,
    filters: { ...(req.filterableFields as any), id: scoped },
    pagination: req.queryConfig.pagination,
  })
  const ownCampaigns = new Set(await listPartnerCampaignIds(req.scope, partnerId))
  res.json({
    promotions: (data || []).map((p: any) => presentPromotion(p, ownCampaigns, partnerId)),
    count: metadata?.count ?? (data || []).length,
    offset: metadata?.skip ?? skip,
    limit: metadata?.take ?? take,
  })
}

/** POST /partners/promotions — create a coupon limited to the partner's own store. */
export const POST = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const partnerId = partnerIdOf(req)
  const { salesChannelId } = await getPartnerSalesChannelId(req.auth_context, req.scope)
  const { additional_data, ...rest } = req.validatedBody as any
  const ownCampaigns = new Set(await listPartnerCampaignIds(req.scope, partnerId))
  const body = fencePromotionCreate(
    rest,
    salesChannelId,
    await listStoreProductIds(req.scope, salesChannelId),
    ownCampaigns
  )

  // A campaign made along with the coupon is named per partner like any other.
  const named = rest.campaign ? { ...body, campaign: storeCampaignIdentifier(partnerId, rest.campaign) } : body
  const { result } = await withPlainIdentifiers(partnerId, () =>
    createPromotionsWorkflow(req.scope).run({ input: { promotionsData: [named], additional_data } })
  )
  const created = (result as any[])[0]

  // Made in the same call as the coupon, so it is this partner's campaign too.
  const newCampaignId: string | null = rest.campaign ? (created.campaign_id ?? created.campaign?.id ?? null) : null

  // An unlinked coupon belongs to no one: no partner could see or delete it,
  // yet its code would still work. Roll the create back if the link fails.
  const link: any = req.scope.resolve(ContainerRegistrationKeys.LINK)
  try {
    await link.create({
      [PARTNER_MODULE]: { partner_id: partnerId },
      [Modules.PROMOTION]: { promotion_id: created.id },
    })
    if (newCampaignId) {
      await linkCampaignToPartner(req.scope, partnerId, newCampaignId)
      ownCampaigns.add(newCampaignId)
    }
  } catch (e) {
    await deletePromotionsWorkflow(req.scope).run({ input: { ids: [created.id] } })
    if (newCampaignId) await deleteCampaignsWorkflow(req.scope).run({ input: { ids: [newCampaignId] } })
    throw e
  }

  const promotion = await refetchPromotion(created.id, req.scope, req.queryConfig.fields)
  res.status(200).json({ promotion: presentPromotion(promotion as any, ownCampaigns, partnerId) })
}
