import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { orderEditAddNewItemWorkflow } from "@medusajs/medusa/core-flows"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { assertNotWorkOrder, tryGetPartnerStore } from "../../../helpers"
import { resolvePartnerOrderEditOrderId } from "../resolve-order-edit-order"
import {
  hasItemWithoutVariant,
  requestedVariantIds,
  unownedVariantIds,
} from "./check-added-variants"

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  // Fails closed: NOT_FOUND unless :id resolves to an order this partner owns.
  const orderId = await resolvePartnerOrderEditOrderId(req.auth_context, req.params.id, req.scope)
  await assertNotWorkOrder(orderId, req.scope)

  const body = (req.body ?? {}) as any

  // 🔴 Every added variant must be sold in the partner's own store channel.
  const { store } = await tryGetPartnerStore(req.auth_context, req.scope)
  if (!store) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Store not found")
  }
  if (hasItemWithoutVariant(body)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Variant not found")
  }
  const ids = requestedVariantIds(body)
  if (ids.length) {
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data: variants } = await query.graph({
      entity: "product_variants",
      fields: ["id", "product.sales_channels.id"],
      filters: { id: ids },
    })
    if (unownedVariantIds(ids, (variants ?? []) as any[], store.default_sales_channel_id).length) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Variant not found")
    }
  }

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
