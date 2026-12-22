import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createPromotionsWorkflow, deletePromotionsWorkflow } from "@medusajs/medusa/core-flows"
import { refetchPromotion } from "@medusajs/medusa/api/admin/promotions/helpers"

import { PARTNER_MODULE } from "../../../modules/partner"
import {
  fencePromotionCreate,
  listPartnerPromotionIds,
  listStoreProductIds,
  presentPromotion,
} from "../../../lib/partner-promotions"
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
  res.json({
    promotions: (data || []).map(presentPromotion),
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
  const body = fencePromotionCreate(rest, salesChannelId, await listStoreProductIds(req.scope, salesChannelId))

  const { result } = await createPromotionsWorkflow(req.scope).run({
    input: { promotionsData: [body], additional_data },
  })
  const created = (result as any[])[0]

  // An unlinked coupon belongs to no one: no partner could see or delete it,
  // yet its code would still work. Roll the create back if the link fails.
  const link: any = req.scope.resolve(ContainerRegistrationKeys.LINK)
  try {
    await link.create({
      [PARTNER_MODULE]: { partner_id: partnerId },
      [Modules.PROMOTION]: { promotion_id: created.id },
    })
  } catch (e) {
    await deletePromotionsWorkflow(req.scope).run({ input: { ids: [created.id] } })
    throw e
  }

  const promotion = await refetchPromotion(created.id, req.scope, req.queryConfig.fields)
  res.status(200).json({ promotion: presentPromotion(promotion as any) })
}
