/**
 * @route POST /partners/designs/:designId/estimate-requests/:requestId/cancel
 *   — the producer takes a request back before accepting any price on it. The
 *   makers asked are told (bell and email) and can no longer price it.
 * @scope partner (design OWNER)
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listEstimateRequests } from "../../../../../../../lib/producer-estimate-requests"
import { cancelEstimateRequest } from "../../../../../../../lib/sample-stage"
import { assertPartnerOwnsDesign } from "../../../../helpers"
import type { PartnerCancelEstimateRequestReq } from "../../validators"

export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerCancelEstimateRequestReq> & {
    params: { designId: string; requestId: string }
  },
  res: MedusaResponse
) => {
  const { partner, design } = await assertPartnerOwnsDesign(req, req.params.designId)
  const { told } = await cancelEstimateRequest(req.scope, {
    inquiry_id: req.params.requestId,
    design_id: design.id,
    producer_partner_id: partner.id,
    design_name: design.name ?? "A design",
    actor_id: req.auth_context.actor_id,
    reason: req.validatedBody.reason ?? null,
  })
  const [estimate_request] = await listEstimateRequests(req.scope, design.id, partner.id, [req.params.requestId])
  res.json({ estimate_request, told })
}
