import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { removeDraftOrderShippingMethodWorkflow, updateDraftOrderShippingMethodWorkflow } from "@medusajs/medusa/core-flows"

import { assertEditNumbers, assertOnOrder } from "../../../../../../../../lib/partner-order-edits"
import { assertStoreOwnsShippingTarget } from "../../../../../../helpers"
import { ownedDraft } from "../../../../../../draft-orders/owned-draft"

/** Change (POST) or take off (DELETE) a shipping method already on the draft. Core writes the change at once, so the method is proved to be on this draft first. */
export const POST = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const { orderId, store } = await ownedDraft(req)
  assertEditNumbers(req.validatedBody, 0)
  await assertOnOrder(req.scope, orderId, { shippingMethodId: req.params.method_id })
  if (req.validatedBody.shipping_option_id) {
    await assertStoreOwnsShippingTarget(store, { shippingOptionId: req.validatedBody.shipping_option_id }, req.scope)
  }
  const { result } = await updateDraftOrderShippingMethodWorkflow(req.scope).run({
    input: { data: { ...req.validatedBody, shipping_method_id: req.params.method_id }, order_id: orderId },
  })
  res.json({ draft_order_preview: result })
}

export const DELETE = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const { orderId } = await ownedDraft(req)
  await assertOnOrder(req.scope, orderId, { shippingMethodId: req.params.method_id })
  const { result } = await removeDraftOrderShippingMethodWorkflow(req.scope).run({
    input: { order_id: orderId, shipping_method_id: req.params.method_id },
  })
  res.json({ draft_order_preview: result })
}
