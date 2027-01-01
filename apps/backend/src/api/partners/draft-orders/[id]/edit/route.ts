import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { beginDraftOrderEditWorkflow, cancelDraftOrderEditWorkflow } from "@medusajs/medusa/core-flows"

import { ownedDraft } from "../../../draft-orders/owned-draft"
import { personOrPartner } from "../../../../../lib/partner-actor"

/** Open an edit on a draft (POST), or throw the open edit away (DELETE). */
export const POST = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const { orderId } = await ownedDraft(req)
  const { result } = await beginDraftOrderEditWorkflow(req.scope).run({
    input: { order_id: orderId, created_by: await personOrPartner(req) } as any,
  })
  res.json({ draft_order_preview: result })
}

export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { orderId } = await ownedDraft(req)
  await cancelDraftOrderEditWorkflow(req.scope).run({ input: { order_id: orderId } })
  res.status(200).json({ id: orderId, object: "draft-order-edit", deleted: true })
}
