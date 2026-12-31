import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { orderEditAddNewItemWorkflow } from "@medusajs/medusa/core-flows"
import { MedusaError } from "@medusajs/framework/utils"
import { assertNotWorkOrder, tryGetPartnerStore } from "../../../helpers"
import { resolvePartnerOrderEditOrderId } from "../resolve-order-edit-order"
import { hasItemWithoutVariant } from "../../../../../lib/partner-order-edit-variants"
import { assertAddedItems, assertEditKeepsBalance } from "../../../../../lib/partner-order-edits"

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
  await assertAddedItems(req.scope, store.default_sales_channel_id, body)
  await assertEditKeepsBalance(req.scope, orderId)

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
