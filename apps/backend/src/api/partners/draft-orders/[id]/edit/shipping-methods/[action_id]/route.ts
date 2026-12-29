import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { removeDraftOrderActionShippingMethodWorkflow, updateDraftOrderActionShippingMethodWorkflow } from "@medusajs/medusa/core-flows"

import { assertActionOnOpenEdit, assertEditNumbers } from "../../../../../../../lib/partner-order-edits"
import { assertStoreOwnsShippingTarget } from "../../../../../helpers"
import { ownedDraft } from "../../../../../draft-orders/owned-draft"

/** Change (POST) or undo (DELETE) a shipping method added in the open edit. */
export const POST = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const { orderId, store } = await ownedDraft(req)
  assertEditNumbers(req.validatedBody, 0)
  await assertActionOnOpenEdit(req.scope, orderId, req.params.action_id)
  await assertStoreOwnsShippingTarget(store, { shippingOptionId: req.validatedBody.shipping_option_id }, req.scope)
  const { result } = await updateDraftOrderActionShippingMethodWorkflow(req.scope).run({
    input: { data: { ...req.validatedBody }, order_id: orderId, action_id: req.params.action_id },
  })
  res.json({ draft_order_preview: result })
}

export const DELETE = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const { orderId } = await ownedDraft(req)
  await assertActionOnOpenEdit(req.scope, orderId, req.params.action_id)
  const { result } = await removeDraftOrderActionShippingMethodWorkflow(req.scope).run({
    input: { order_id: orderId, action_id: req.params.action_id },
  })
  res.json({ draft_order_preview: result })
}
