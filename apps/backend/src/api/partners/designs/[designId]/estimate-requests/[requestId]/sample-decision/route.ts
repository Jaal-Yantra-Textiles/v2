/**
 * @route POST /partners/designs/:designId/estimate-requests/:requestId/sample-decision
 *   — the producer has checked the sample: `approve` makes the full order's
 *   request(s) to the same maker(s); `stop` ends it there. `:requestId` is the
 *   sample's last stage. Nothing is paid here: the full order is accepted and
 *   paid like any other request.
 * @scope partner (design OWNER)
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listEstimateRequests } from "../../../../../../../lib/producer-estimate-requests"
import { decideSampleWorkflow } from "../../../../../../../workflows/design-inquiries/decide-sample"
import { assertPartnerOwnsDesign } from "../../../../helpers"
import type { PartnerDecideSampleReq } from "../../validators"

export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerDecideSampleReq> & {
    params: { designId: string; requestId: string }
  },
  res: MedusaResponse
) => {
  const { partner, design } = await assertPartnerOwnsDesign(req, req.params.designId)
  const { result } = await decideSampleWorkflow(req.scope).run({
    input: {
      producer_partner_id: partner.id,
      design_id: design.id,
      design_name: design.name ?? "A design",
      inquiry_id: req.params.requestId,
      decision: req.validatedBody.decision,
      notes: req.validatedBody.notes ?? null,
      fabric_id: req.validatedBody.fabric_id ?? null,
    },
  })
  const ids = [req.params.requestId, ...result.full_requests.map((r) => r.inquiry_id)]
  const rows = await listEstimateRequests(req.scope, design.id, partner.id, ids)
  res.status(201).json({
    sample: rows.find((r) => r.id === req.params.requestId),
    full_requests: ids.slice(1).map((id) => rows.find((r) => r.id === id)).filter(Boolean),
  })
}
