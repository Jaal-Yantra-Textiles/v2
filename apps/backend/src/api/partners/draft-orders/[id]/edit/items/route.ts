import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { addDraftOrderItemsWorkflow } from "@medusajs/medusa/core-flows"

import { assertAddedItems } from "../../../../../../lib/partner-order-edits"
import { ownedDraft } from "../../../../draft-orders/owned-draft"

/** Add lines: a variant sold in this store, or a custom line with a title. */
export const POST = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const { orderId, store } = await ownedDraft(req)
  await assertAddedItems(req.scope, store.default_sales_channel_id, req.validatedBody)
  const { result } = await addDraftOrderItemsWorkflow(req.scope).run({
    input: { ...req.validatedBody, order_id: orderId },
  })
  res.json({ draft_order_preview: result })
}
