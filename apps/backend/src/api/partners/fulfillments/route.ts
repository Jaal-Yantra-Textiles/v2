import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { createFulfillmentWorkflow } from "@medusajs/medusa/core-flows"
import {
  assertNotWorkOrder,
  getPartnerStore,
  partnerStoreLocationIds,
  validatePartnerOrderOwnership,
} from "../helpers"
import { checkPartnerFulfillmentBody } from "./check-create-body"

/**
 * Standalone fulfillment create. partner-ui has a hook for it
 * (`useCreateFulfillment`) but no screen calls it today; order fulfillments go
 * through `/partners/orders/:id/fulfillments`. Guarded anyway (2026-12-11).
 */
export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { store } = await getPartnerStore(req.auth_context, req.scope)
  const owned = await partnerStoreLocationIds(store, req.scope)
  const { orderId } = checkPartnerFulfillmentBody(req.body, owned)

  await validatePartnerOrderOwnership(req.auth_context, orderId, req.scope)
  await assertNotWorkOrder(orderId, req.scope)

  // `order_id` is not part of the workflow input; strip it so the input is
  // exactly what the workflow expects.
  const { order_id: _orderId, ...input } = (req.body ?? {}) as any
  const { result } = await createFulfillmentWorkflow(req.scope).run({
    input,
  })

  res.json({ fulfillment: result })
}
