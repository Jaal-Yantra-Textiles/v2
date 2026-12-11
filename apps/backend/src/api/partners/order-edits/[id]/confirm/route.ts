import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { confirmOrderEditRequestWorkflow } from "@medusajs/medusa/core-flows"
import { assertNotWorkOrder } from "../../../helpers"
import { resolvePartnerOrderEditOrderId } from "../resolve-order-edit-order"

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  // Fails closed: NOT_FOUND unless :id resolves to an order this partner owns.
  const orderId = await resolvePartnerOrderEditOrderId(req.auth_context, req.params.id, req.scope)
  await assertNotWorkOrder(orderId, req.scope)

  const { result } = await confirmOrderEditRequestWorkflow(req.scope).run({
    input: {
      order_id: orderId,
      confirmed_by: req.auth_context.actor_id,
    },
  })

  res.json({ order_preview: result })
}
