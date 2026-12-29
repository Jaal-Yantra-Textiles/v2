import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { orderEditUpdateItemQuantityWorkflow } from "@medusajs/medusa/core-flows"

import { assertEditKeepsBalance, assertEditNumbers, assertOnOrder } from "../../../../../../../lib/partner-order-edits"
import { assertNotWorkOrder } from "../../../../../helpers"
import { resolvePartnerOrderEditOrderId } from "../../../resolve-order-edit-order"

/** Medusa's name for changing a line that was already on the order. */
export const POST = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const orderId = await resolvePartnerOrderEditOrderId(req.auth_context, req.params.id, req.scope)
  await assertNotWorkOrder(orderId, req.scope)
  assertEditNumbers(req.validatedBody, 0)
  await assertOnOrder(req.scope, orderId, { itemId: req.params.item_id })
  await assertEditKeepsBalance(req.scope, orderId)

  const { result } = await orderEditUpdateItemQuantityWorkflow(req.scope).run({
    input: { order_id: orderId, items: [{ ...req.validatedBody, id: req.params.item_id }] },
  })
  res.json({ order_preview: result })
}
