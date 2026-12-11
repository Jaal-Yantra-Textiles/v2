import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { capturePaymentWorkflow } from "@medusajs/medusa/core-flows"
import { assertPartnerOwnsPayment, getPartnerSalesChannelId } from "../../../helpers"

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  await getPartnerSalesChannelId(req.auth_context, req.scope)
  // 🔴 The payment must be on an order this partner owns (NOT_FOUND otherwise).
  await assertPartnerOwnsPayment(req.auth_context, req.params.id, req.scope)

  const body = (req.body ?? {}) as any
  const { result } = await capturePaymentWorkflow(req.scope).run({
    input: {
      payment_id: req.params.id,
      captured_by: req.auth_context.actor_id,
      amount: body.amount,
    },
  })

  res.json({ payment: result })
}
