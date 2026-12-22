import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { deletePromotionsWorkflow, updatePromotionsWorkflow } from "@medusajs/medusa/core-flows"
import { refetchPromotion } from "@medusajs/medusa/api/admin/promotions/helpers"

import { assertPartnerOwnsPromotion, fencePromotionUpdate, presentPromotion } from "../../../../lib/partner-promotions"
import { partnerIdOf } from "../helpers"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { id } = await assertPartnerOwnsPromotion(req.scope, partnerIdOf(req), req.params.id)
  const promotion = await refetchPromotion(id, req.scope, req.queryConfig.fields)
  res.status(200).json({ promotion: presentPromotion(promotion as any) })
}

export const POST = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const { id } = await assertPartnerOwnsPromotion(req.scope, partnerIdOf(req), req.params.id)
  const { additional_data, ...rest } = req.validatedBody as any
  await updatePromotionsWorkflow(req.scope).run({
    input: { promotionsData: [{ id, ...fencePromotionUpdate(rest) }], additional_data },
  })
  const promotion = await refetchPromotion(id, req.scope, req.queryConfig.fields)
  res.status(200).json({ promotion: presentPromotion(promotion as any) })
}

export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { id } = await assertPartnerOwnsPromotion(req.scope, partnerIdOf(req), req.params.id)
  await deletePromotionsWorkflow(req.scope).run({ input: { ids: [id] } })
  res.status(200).json({ id, object: "promotion", deleted: true })
}
