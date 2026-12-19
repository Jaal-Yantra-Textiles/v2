import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { markOrderPaid } from "../../../../../lib/payments/order-mark-paid"
import { assertNotWorkOrder, validatePartnerOrderOwnership } from "../../../helpers"

/**
 * POST /partners/orders/:id/mark-paid — the buyer paid outside the platform
 * (cash, UPI, bank transfer). `preview: true` shows the amount; `confirm:
 * true` records the whole outstanding amount as paid.
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  await validatePartnerOrderOwnership(req.auth_context, req.params.id, req.scope)
  await assertNotWorkOrder(req.params.id, req.scope)
  const body = (req.validatedBody ?? {}) as { preview?: boolean; confirm?: boolean }
  if (!body.preview && !body.confirm) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Run with preview:true first, then confirm:true to record the payment."
    )
  }
  const result = await markOrderPaid(req.scope, {
    order_id: req.params.id,
    preview: Boolean(body.preview),
    captured_by: req.auth_context.actor_id,
  })
  res.json(result)
}
