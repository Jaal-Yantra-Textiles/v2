import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { updateDraftOrderItemWorkflow } from "@medusajs/medusa/core-flows"

import { assertEditNumbers, assertOnOrder } from "../../../../../../../../lib/partner-order-edits"
import { ownedDraft } from "../../../../../../draft-orders/owned-draft"

/** Change a line that is already on the draft (quantity 0 removes it). */
export const POST = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const { orderId } = await ownedDraft(req)
  assertEditNumbers(req.validatedBody, 0)
  await assertOnOrder(req.scope, orderId, { itemId: req.params.item_id })
  const { result } = await updateDraftOrderItemWorkflow(req.scope).run({
    input: { order_id: orderId, items: [{ ...req.validatedBody, id: req.params.item_id }] },
  })
  res.json({ draft_order_preview: result })
}
