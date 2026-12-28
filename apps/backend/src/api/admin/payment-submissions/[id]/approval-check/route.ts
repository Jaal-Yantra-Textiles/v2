import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { readApprovalCheck } from "../../../../../workflows/payment_submissions/lib/approval-check"

/**
 * GET /admin/payment-submissions/:id/approval-check?amount_override=
 *
 * What staff should know before approving (#1712), for the amount they typed.
 * The review drawer asks again at the moment of approving, so the answer is
 * never older than the click.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const { amount_override } = req.validatedQuery as { amount_override?: number }

  return res.status(200).json({
    approval_check: await readApprovalCheck(req.scope, req.params.id, { amount_override }),
  })
}
