import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createOrderShipmentWorkflow } from "@medusajs/medusa/core-flows"
import { assertNotWorkOrder, validatePartnerOrderOwnership } from "../../../../../helpers"
import { mergeShipmentLabels } from "../../../../../../../lib/shipment-labels"

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  await validatePartnerOrderOwnership(req.auth_context, req.params.id, req.scope)
  await assertNotWorkOrder(req.params.id, req.scope)

  const body = (req.body ?? {}) as any

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: orders } = await query.graph({
    entity: "order",
    filters: { id: req.params.id },
    fields: [
      "id",
      "fulfillments.id",
      "fulfillments.items.line_item_id",
      "fulfillments.items.quantity",
      "fulfillments.labels.*",
    ],
  })
  const fulfillment = ((orders?.[0] as any)?.fulfillments ?? []).find(
    (f: any) => f?.id === req.params.fulfillmentId
  )

  const { result } = await createOrderShipmentWorkflow(req.scope).run({
    input: {
      order_id: req.params.id,
      fulfillment_id: req.params.fulfillmentId,
      items:
        body.items ??
        (fulfillment?.items ?? []).map((i: any) => ({
          id: i.line_item_id,
          quantity: Number(i.quantity),
        })),
      labels: mergeShipmentLabels(fulfillment?.labels, body) as any,
      no_notification: body.no_notification,
      metadata: body.metadata,
      additional_data: body.additional_data,
    },
  })

  res.json({ order: result })
}
