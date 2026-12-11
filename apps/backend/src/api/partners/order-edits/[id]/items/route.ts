import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { orderEditAddNewItemWorkflow } from "@medusajs/medusa/core-flows"
import { resolvePartnerOrderEditOrderId } from "../resolve-order-edit-order"

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  // Fails closed: NOT_FOUND unless :id resolves to an order this partner owns.
  const orderId = await resolvePartnerOrderEditOrderId(req.auth_context, req.params.id, req.scope)

  const body = (req.body ?? {}) as any
  const { result } = await orderEditAddNewItemWorkflow(req.scope).run({
    input: {
      ...body,
      // After the spread: a body `order_id` must not redirect the edit to an
      // order whose ownership was never checked.
      order_id: orderId,
    },
  })

  res.json({ order_preview: result })
}
