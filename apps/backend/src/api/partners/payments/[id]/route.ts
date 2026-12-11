import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { assertPartnerOwnsPayment, getPartnerSalesChannelId } from "../../helpers"

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  await getPartnerSalesChannelId(req.auth_context, req.scope)
  // 🔴 The payment must be on an order this partner owns (NOT_FOUND otherwise).
  await assertPartnerOwnsPayment(req.auth_context, req.params.id, req.scope)

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "payment",
    fields: ["*", "*refunds", "*refunds.refund_reason"],
    filters: { id: req.params.id },
  })

  res.json({ payment: data?.[0] })
}
