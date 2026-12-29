import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { addDraftOrderPromotionWorkflow, removeDraftOrderPromotionsWorkflow } from "@medusajs/medusa/core-flows"

import { assertOwnPromoCodes } from "../../../../../../lib/partner-order-edits"
import { ownedDraft } from "../../../../draft-orders/owned-draft"

/** Add or remove the partner's own coupons by code. */
export const POST = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const { orderId, partner } = await ownedDraft(req)
  await assertOwnPromoCodes(req.scope, partner.id, req.validatedBody.promo_codes)
  const { result } = await addDraftOrderPromotionWorkflow(req.scope).run({
    input: { promo_codes: req.validatedBody.promo_codes, order_id: orderId },
  })
  res.json({ draft_order_preview: result })
}

export const DELETE = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const { orderId, partner } = await ownedDraft(req)
  await assertOwnPromoCodes(req.scope, partner.id, req.validatedBody.promo_codes)
  const { result } = await removeDraftOrderPromotionsWorkflow(req.scope).run({
    input: { promo_codes: req.validatedBody.promo_codes, order_id: orderId },
  })
  res.json({ draft_order_preview: result })
}
