import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { removeDraftOrderActionItemWorkflow, updateDraftOrderActionItemWorkflow } from "@medusajs/medusa/core-flows"

import { assertActionOnOpenEdit, assertEditNumbers } from "../../../../../../../lib/partner-order-edits"
import { ownedDraft } from "../../../../../draft-orders/owned-draft"

/** Change (POST) or undo (DELETE) a line change made in the open edit. */
export const POST = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const { orderId } = await ownedDraft(req)
  assertEditNumbers(req.validatedBody, "positive")
  await assertActionOnOpenEdit(req.scope, orderId, req.params.action_id)
  const { result } = await updateDraftOrderActionItemWorkflow(req.scope).run({
    input: { data: req.validatedBody, order_id: orderId, action_id: req.params.action_id },
  })
  res.json({ draft_order_preview: result })
}

export const DELETE = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const { orderId } = await ownedDraft(req)
  await assertActionOnOpenEdit(req.scope, orderId, req.params.action_id)
  const { result } = await removeDraftOrderActionItemWorkflow(req.scope).run({
    input: { order_id: orderId, action_id: req.params.action_id },
  })
  res.json({ draft_order_preview: result })
}
