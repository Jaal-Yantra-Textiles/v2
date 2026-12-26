import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listSellerRemainders } from "../../../../../../lib/jyt-link-seller-payouts"
import { requirePartner } from "../../../../../../lib/require-partner"
import { recordSellerPayoutWorkflow } from "../../../../../../workflows/jyt-link/seller-payout"
import type { AdminLinkSellerPayoutBody } from "../validators"

/**
 * POST /admin/partners/:id/link-payments/payout — #3062: staff sent the
 * seller one bank transfer for these payments' remainders; write it down.
 * All or nothing, once per payment.
 */
export const POST = async (req: AuthenticatedMedusaRequest<AdminLinkSellerPayoutBody>, res: MedusaResponse) => {
  const partnerId = String(req.params.id)
  await requirePartner(req.scope, partnerId)
  const body = req.validatedBody as AdminLinkSellerPayoutBody
  const { result: payout } = await recordSellerPayoutWorkflow(req.scope).run({
    input: { partner_id: partnerId, ...body, by: req.auth_context?.actor_id ?? null },
  })
  res.status(201).json({ payout, totals: (await listSellerRemainders(req.scope, partnerId)).totals })
}
