import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { createOrderEditShippingMethodWorkflow } from "@medusajs/medusa/core-flows"

import { assertEditNumbers, assertShippingChangeKeepsBalance } from "../../../../../lib/partner-order-edits"
import { assertNotWorkOrder, assertStoreOwnsShippingTarget, tryGetPartnerStore } from "../../../helpers"
import { resolvePartnerOrderEditOrderId } from "../resolve-order-edit-order"

/** Add a shipping method to the open edit, from this store's own shipping options. */
export const POST = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const orderId = await resolvePartnerOrderEditOrderId(req.auth_context, req.params.id, req.scope)
  await assertNotWorkOrder(orderId, req.scope)
  assertEditNumbers(req.validatedBody, 0)
  const { store } = await tryGetPartnerStore(req.auth_context, req.scope)
  if (!store) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Store not found")
  await assertStoreOwnsShippingTarget(store, { shippingOptionId: req.validatedBody.shipping_option_id }, req.scope)
  await assertShippingChangeKeepsBalance(req.scope, orderId)

  const { result } = await createOrderEditShippingMethodWorkflow(req.scope).run({
    input: { ...req.validatedBody, order_id: orderId },
  })
  res.json({ order_preview: result })
}
