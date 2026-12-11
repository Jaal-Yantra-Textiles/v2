import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { cancelBeginOrderEditWorkflow } from "@medusajs/medusa/core-flows"
import { assertNotWorkOrder } from "../../helpers"
import { resolvePartnerOrderEditOrderId } from "./resolve-order-edit-order"

export const DELETE = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  // Fails closed: NOT_FOUND unless :id resolves to an order this partner owns.
  const orderId = await resolvePartnerOrderEditOrderId(req.auth_context, req.params.id, req.scope)
  await assertNotWorkOrder(orderId, req.scope)

  await cancelBeginOrderEditWorkflow(req.scope).run({
    input: {
      order_id: orderId,
    },
  })

  res.json({ id: req.params.id, object: "order-edit", deleted: true })
}
