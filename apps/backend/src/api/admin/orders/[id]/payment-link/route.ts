import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { sendOrderPaymentLink } from "../../../../../lib/payments/order-payment-link"

/**
 * POST /admin/orders/:id/payment-link
 *
 * Email the buyer the link to pay what the order still owes: a staff-built
 * order (converted draft order, in-person sale) with nothing or not enough
 * paid. Reuses an open payment collection for exactly the outstanding amount,
 * else creates one, and emails the storefront payment page.
 *
 * `{ preview: true }` returns the recipient, amount and link and writes
 * nothing (no collection is created in preview). Anything else must carry
 * `confirm: true`: it emails the buyer, which cannot be recalled.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const body = (req.validatedBody ?? req.body ?? {}) as { preview?: boolean; confirm?: boolean }
  if (!body.preview && !body.confirm) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Sending a payment link emails the buyer. Run with preview:true first, then pass confirm:true."
    )
  }
  const result = await sendOrderPaymentLink(req.scope, {
    order_id: req.params.id,
    preview: Boolean(body.preview),
  })
  return res.json(result)
}
