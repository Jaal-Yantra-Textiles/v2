import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { createShipmentWorkflow } from "@medusajs/medusa/core-flows"
import { assertPartnerOwnsFulfillment, getPartnerSalesChannelId } from "../../../helpers"

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  await getPartnerSalesChannelId(req.auth_context, req.scope)
  // 🔴 The fulfillment must be on an order this partner owns (NOT_FOUND otherwise).
  await assertPartnerOwnsFulfillment(req.auth_context, req.params.id, req.scope)

  const body = (req.body ?? {}) as any
  const { result } = await createShipmentWorkflow(req.scope).run({
    input: {
      ...body,
      // After the spread: a body `id` must not redirect the shipment to a
      // fulfillment whose ownership was never checked.
      id: req.params.id,
    },
  })

  res.json({ fulfillment: result })
}
