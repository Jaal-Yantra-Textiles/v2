import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { requestDraftOrderEditWorkflow } from "@medusajs/medusa/core-flows"

import { ownedDraft } from "../../../../draft-orders/owned-draft"

/** Mark the open edit as ready to confirm. */
export const POST = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const { orderId } = await ownedDraft(req)
  const { result } = await requestDraftOrderEditWorkflow(req.scope).run({
    input: { order_id: orderId, requested_by: req.auth_context.actor_id },
  })
  res.json({ draft_order_preview: result })
}
