/**
 * @route POST /partners/designs/:designId/estimate-requests/:requestId/withdraw
 *   — #2753 S2e: the producer takes back an accepted estimate they have not
 *   paid for. The bill and its link are cancelled and the request reopens.
 *   Refused once any money is in (the job has gone to the maker).
 * @scope partner (design OWNER)
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { withdrawEstimateAcceptanceWorkflow } from "../../../../../../../workflows/design-inquiries/withdraw-estimate-acceptance"
import { assertPartnerOwnsDesign } from "../../../../helpers"

export const POST = async (
  req: AuthenticatedMedusaRequest & { params: { designId: string; requestId: string } },
  res: MedusaResponse
) => {
  const { partner, design } = await assertPartnerOwnsDesign(req, req.params.designId)
  const { result } = await withdrawEstimateAcceptanceWorkflow(req.scope).run({
    input: { producer_partner_id: partner.id, design_id: design.id, inquiry_id: req.params.requestId },
  })
  res.status(200).json({ withdrawn: result })
}
