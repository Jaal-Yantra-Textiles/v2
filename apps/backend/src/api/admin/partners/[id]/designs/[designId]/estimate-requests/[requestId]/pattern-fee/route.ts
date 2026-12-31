/**
 * @route POST /admin/partners/:id/designs/:designId/estimate-requests/:requestId/pattern-fee
 *   — staff set the one-time pattern cost on one maker's answer to a sample
 *   request, also above the usual. Refused once the price is accepted.
 * @scope admin
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { listEstimateRequests } from "../../../../../../../../../lib/producer-estimate-requests"
import { setSamplePatternFee } from "../../../../../../../../../lib/sample-price"
import type { StaffSetPatternFeeReq } from "../../../../../../../../partners/designs/[designId]/estimate-requests/validators"

export const POST = async (req: AuthenticatedMedusaRequest<StaffSetPatternFeeReq>, res: MedusaResponse) => {
  const { id, designId, requestId } = req.params
  const mine = () => listEstimateRequests(req.scope, designId, id, [requestId])
  if (!(await mine()).length) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Estimate request not found")
  await setSamplePatternFee(req.scope, {
    inquiry_id: requestId,
    response_id: req.validatedBody.response_id,
    pattern_fee: req.validatedBody.pattern_fee,
    user_id: req.auth_context.actor_id,
  })
  res.json({ estimate_request: (await mine())[0] })
}
