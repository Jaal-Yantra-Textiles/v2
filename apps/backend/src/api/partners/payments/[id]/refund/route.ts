import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { refundPaymentWorkflow } from "@medusajs/medusa/core-flows"
import {
  assertNotWorkOrder,
  assertPartnerOwnsPayment,
  getPartnerSalesChannelId,
} from "../../../helpers"
import { pickRefundInput } from "./pick-refund-input"

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  await getPartnerSalesChannelId(req.auth_context, req.scope)
  // 🔴 The payment must be on an order this partner owns (NOT_FOUND otherwise).
  const { orderId } = await assertPartnerOwnsPayment(req.auth_context, req.params.id, req.scope)
  // A work order has no retail payments to move (NOT_ALLOWED).
  await assertNotWorkOrder(orderId, req.scope)

  const { result } = await refundPaymentWorkflow(req.scope).run({
    input: pickRefundInput(req.body, req.params.id, req.auth_context.actor_id),
  })

  res.json({ payment: result })
}
