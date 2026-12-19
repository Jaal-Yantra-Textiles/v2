import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { sendOrderPaymentLink } from "../../../../../lib/payments/order-payment-link"
import { assertNotWorkOrder, validatePartnerOrderOwnership } from "../../../helpers"

/**
 * POST /partners/orders/:id/payment-link — a link for the buyer to pay what
 * the order still owes (one payment collection for exactly that amount;
 * reused if already open).
 *
 * `preview: true` shows the amount and changes nothing. `confirm: true`
 * makes the link and EMAILS it to the buyer; add `send_email: false` to only
 * make it, for the partner to share themselves.
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  await validatePartnerOrderOwnership(req.auth_context, req.params.id, req.scope)
  await assertNotWorkOrder(req.params.id, req.scope)
  const body = (req.validatedBody ?? {}) as { preview?: boolean; confirm?: boolean; send_email?: boolean }
  if (!body.preview && !body.confirm) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Run with preview:true first, then confirm:true to make the link."
    )
  }
  const result = await sendOrderPaymentLink(req.scope, {
    order_id: req.params.id,
    preview: Boolean(body.preview),
    notify: body.send_email !== false,
  })
  res.json(result)
}
