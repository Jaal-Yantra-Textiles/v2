import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { cancelOrderFulfillmentWorkflow } from "@medusajs/medusa/core-flows"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { bookedOverLink } from "../../../../../../../modules/shipping-providers/cod-carrier"
import { partnerAccountIdOf } from "../../../../../../../modules/shipping-providers/partner-shipping-account"
import { cancelShipmentForFulfillment } from "../../../../../../../workflows/orders/cancel-shipment"
import { assertNotWorkOrder, validatePartnerOrderOwnership } from "../../../../../helpers"

/**
 * A label made on the partner's OWN courier account is theirs to cancel, and
 * nobody at JYT can do it for them: cancel it there first. So is a cash parcel
 * a dedicated server booked over the JYT link: JYT cancels it when asked. When the courier
 * refuses, the parcel is still live, so the fulfillment stays too. (A label on
 * JYT's account is cancelled by JYT staff. A parcel booked by the Delhivery
 * or JYT shipping option itself is cancelled by the core workflow.)
 */
async function cancelOnOwnAccount(req: AuthenticatedMedusaRequest) {
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: ["id", "fulfillments.id", "fulfillments.provider_id", "fulfillments.data", "fulfillments.shipped_at", "fulfillments.canceled_at"],
    filters: { id: req.params.id },
  })
  const f = data?.[0]?.fulfillments?.find((x: any) => x.id === req.params.fulfillmentId)
  if (!f || f.canceled_at || f.shipped_at || (!partnerAccountIdOf(f.data) && !bookedOverLink(f.data))) return
  if (/^(delhivery|jyt-link)/.test(String(f.provider_id || ""))) return
  await cancelShipmentForFulfillment(req.scope, {
    orderId: req.params.id,
    fulfillmentId: f.id,
    notifyCustomer: false,
  })
}

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  await validatePartnerOrderOwnership(req.auth_context, req.params.id, req.scope)
  await assertNotWorkOrder(req.params.id, req.scope)

  await cancelOnOwnAccount(req)

  const body = req.body as any
  await cancelOrderFulfillmentWorkflow(req.scope).run({
    input: {
      order_id: req.params.id,
      fulfillment_id: req.params.fulfillmentId,
      no_notification: body?.no_notification,
    },
  })

  res.json({ order: { id: req.params.id } })
}
