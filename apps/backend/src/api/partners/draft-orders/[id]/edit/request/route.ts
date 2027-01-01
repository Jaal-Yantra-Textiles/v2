import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { requestDraftOrderEditWorkflow } from "@medusajs/medusa/core-flows"

import { ownedDraft } from "../../../../draft-orders/owned-draft"
import { personOrPartner } from "../../../../../../lib/partner-actor"

/** Mark the open edit as ready to confirm. */
export const POST = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const { orderId } = await ownedDraft(req)
  const { result } = await requestDraftOrderEditWorkflow(req.scope).run({
    input: { order_id: orderId, requested_by: await personOrPartner(req) },
  })
  res.json({ draft_order_preview: result })
}
