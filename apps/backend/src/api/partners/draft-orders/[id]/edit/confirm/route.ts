import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { confirmDraftOrderEditWorkflow } from "@medusajs/medusa/core-flows"

import { ownedDraft } from "../../../../draft-orders/owned-draft"
import { personOrPartner } from "../../../../../../lib/partner-actor"

/** Apply the open edit to the draft. */
export const POST = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const { orderId } = await ownedDraft(req)
  const { result } = await confirmDraftOrderEditWorkflow(req.scope).run({
    input: { order_id: orderId, confirmed_by: await personOrPartner(req) },
  })
  res.json({ draft_order_preview: result })
}
