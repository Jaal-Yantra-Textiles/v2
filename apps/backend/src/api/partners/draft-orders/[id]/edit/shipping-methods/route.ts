import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { addDraftOrderShippingMethodsWorkflow } from "@medusajs/medusa/core-flows"

import { assertEditNumbers } from "../../../../../../lib/partner-order-edits"
import { assertStoreOwnsShippingTarget } from "../../../../helpers"
import { ownedDraft } from "../../../../draft-orders/owned-draft"

/** Add a shipping method from one of this store's own shipping options. */
export const POST = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const { orderId, store } = await ownedDraft(req)
  assertEditNumbers(req.validatedBody, 0)
  await assertStoreOwnsShippingTarget(store, { shippingOptionId: req.validatedBody.shipping_option_id }, req.scope)
  const { result } = await addDraftOrderShippingMethodsWorkflow(req.scope).run({
    input: { ...req.validatedBody, order_id: orderId },
  })
  res.json({ draft_order_preview: result })
}
