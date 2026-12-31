import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { applyOrderCredit } from "../../../../../lib/payments/apply-order-credit"
import type { ApplyOrderCreditBody } from "./validators"

/**
 * POST /admin/orders/:id/apply-credit (order #5022)
 *
 * Take money the buyer paid outside the system off what she still owes:
 * books a core credit line, lowers the payment schedule's unpaid balance by
 * the same amount, and (unless notify_customer:false) emails the buyer.
 *
 * `preview: true` changes nothing and returns owed before/after, the schedule
 * change and the rendered email. A real apply must carry `confirm: true`.
 * Refused (400) when the credit is more than the order owes or than the
 * schedule's unpaid balance, or when the balance link is already out.
 */
export const POST = async (req: MedusaRequest<ApplyOrderCreditBody>, res: MedusaResponse) => {
  const body = req.validatedBody as ApplyOrderCreditBody
  const preview = Boolean(body.preview)

  if (!preview && !body.confirm) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Applying a credit changes what the buyer owes and emails them. Run with preview:true first, then pass confirm:true."
    )
  }

  const result = await applyOrderCredit(req.scope, {
    order_id: req.params.id,
    amount: body.amount,
    reason: body.reason,
    note: body.note ?? null,
    notify_customer: body.notify_customer !== false,
    preview,
    applied_by: (req as any).auth_context?.actor_id ?? null,
  })

  return res.json(result)
}
