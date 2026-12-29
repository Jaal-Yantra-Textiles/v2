import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  orderEditUpdateItemQuantityWorkflow,
  removeItemOrderEditActionWorkflow,
  updateOrderEditAddItemWorkflow,
} from "@medusajs/medusa/core-flows"
import { assertEditKeepsBalance, assertEditNumbers } from "../../../../../../lib/partner-order-edits"
import { assertNotWorkOrder } from "../../../../helpers"
import { resolvePartnerOrderEditOrderId } from "../../resolve-order-edit-order"
import { planOrderEditItemUpdate } from "./plan-item-update"

/**
 * `:itemId` is a line item id (`ordli_…`, an item that was on the order) OR an
 * ITEM_ADD action id (`ordchact_…`, an item added in this edit) — see
 * plan-item-update.ts. DELETE always takes an action id (undo an action), as
 * Medusa admin's `/admin/order-edits/:id/items/:action_id` does.
 */

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  // Fails closed: NOT_FOUND unless :id resolves to an order this partner owns.
  const orderId = await resolvePartnerOrderEditOrderId(req.auth_context, req.params.id, req.scope)
  await assertNotWorkOrder(orderId, req.scope)

  // Workflow input is built from scratch (never a body spread), so a body
  // `order_id` cannot redirect the edit to an order that was never checked.
  assertEditNumbers(req.body as any, 0)
  await assertEditKeepsBalance(req.scope, orderId)
  const plan = planOrderEditItemUpdate(req.params.itemId, req.body)
  const { result } =
    plan.kind === "original_item"
      ? await orderEditUpdateItemQuantityWorkflow(req.scope).run({
          input: { order_id: orderId, items: plan.items },
        })
      : await updateOrderEditAddItemWorkflow(req.scope).run({
          input: { order_id: orderId, action_id: plan.action_id, data: plan.data },
        })

  res.json({ order_preview: result })
}

export const DELETE = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  // Fails closed: NOT_FOUND unless :id resolves to an order this partner owns.
  const orderId = await resolvePartnerOrderEditOrderId(req.auth_context, req.params.id, req.scope)
  await assertNotWorkOrder(orderId, req.scope)

  const { result } = await removeItemOrderEditActionWorkflow(req.scope).run({
    input: {
      order_id: orderId,
      action_id: req.params.itemId,
    },
  })

  res.json({ order_preview: result })
}
