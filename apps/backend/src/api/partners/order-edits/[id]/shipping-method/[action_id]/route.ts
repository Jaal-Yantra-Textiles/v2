import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { removeOrderEditShippingMethodWorkflow, updateOrderEditShippingMethodWorkflow } from "@medusajs/medusa/core-flows"

import {
  assertActionOnOpenEdit,
  assertEditNumbers,
  assertShippingChangeKeepsBalance,
} from "../../../../../../lib/partner-order-edits"
import { assertNotWorkOrder } from "../../../../helpers"
import { resolvePartnerOrderEditOrderId } from "../../resolve-order-edit-order"

/** Change the price or note of a shipping method added in this edit. */
export const POST = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const orderId = await resolvePartnerOrderEditOrderId(req.auth_context, req.params.id, req.scope)
  await assertNotWorkOrder(orderId, req.scope)
  assertEditNumbers(req.validatedBody, 0)
  await assertActionOnOpenEdit(req.scope, orderId, req.params.action_id)
  await assertShippingChangeKeepsBalance(req.scope, orderId)

  const { result } = await updateOrderEditShippingMethodWorkflow(req.scope).run({
    input: { data: { ...req.validatedBody }, order_id: orderId, action_id: req.params.action_id },
  })
  res.json({ order_preview: result })
}

/** Undo it. Always allowed: it only brings the order back to what it was. */
export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const orderId = await resolvePartnerOrderEditOrderId(req.auth_context, req.params.id, req.scope)
  await assertNotWorkOrder(orderId, req.scope)
  await assertActionOnOpenEdit(req.scope, orderId, req.params.action_id)

  const { result } = await removeOrderEditShippingMethodWorkflow(req.scope).run({
    input: { order_id: orderId, action_id: req.params.action_id },
  })
  res.json({ order_preview: result })
}
