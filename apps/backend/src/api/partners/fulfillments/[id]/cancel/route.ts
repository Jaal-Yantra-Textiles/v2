import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { cancelFulfillmentWorkflow } from "@medusajs/medusa/core-flows"
import { assertPartnerOwnsFulfillment, getPartnerSalesChannelId } from "../../../helpers"

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  await getPartnerSalesChannelId(req.auth_context, req.scope)
  // 🔴 The fulfillment must be on an order this partner owns (NOT_FOUND otherwise).
  await assertPartnerOwnsFulfillment(req.auth_context, req.params.id, req.scope)

  const { result } = await cancelFulfillmentWorkflow(req.scope).run({
    input: { id: req.params.id },
  })

  res.json({ fulfillment: result })
}
