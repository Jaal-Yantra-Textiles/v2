import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { assertNotWorkOrder, validatePartnerOrderOwnership } from "../../../helpers"
import { pickOrderChangeUpdate } from "./pick-order-change-update"

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  // Look up the order change to find its order_id
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order_change",
    fields: ["id", "order_id"],
    filters: { id: req.params.orderChangeId },
  })

  // 🔴 Fail closed (2026-12-11 audit): no change, or a change with no order,
  // used to skip the ownership check and update the row anyway.
  const orderChange = data?.[0] as any
  if (!orderChange?.order_id) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order change not found")
  }
  await validatePartnerOrderOwnership(req.auth_context, orderChange.order_id, req.scope)
  await assertNotWorkOrder(orderChange.order_id, req.scope)

  const orderService = req.scope.resolve(Modules.ORDER) as any
  const change = await orderService.updateOrderChanges(
    req.params.orderChangeId,
    pickOrderChangeUpdate(req.body)
  )

  res.json({ order_change: change })
}
