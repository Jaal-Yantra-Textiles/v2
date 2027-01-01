/**
 * @route POST /partners/designs/:designId/inspection-price — what JYT's paid
 *   inspection would cost on a request that is not sent yet, with each maker's
 *   likely price. Reads only: a POST because the request form is its question.
 * @scope partner (design OWNER)
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { quoteDraftInspection } from "../../../../../lib/jyt-inspection"
import { assertPartnerOwnsDesign } from "../../helpers"
import type { PartnerInspectionPriceReq } from "../estimate-requests/validators"

export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerInspectionPriceReq> & { params: { designId: string } },
  res: MedusaResponse
) => {
  const { partner, design } = await assertPartnerOwnsDesign(req, req.params.designId)
  res.json({ inspection: await quoteDraftInspection(req.scope, { ...req.validatedBody, producer_partner_id: partner.id, design_id: design.id }) })
}
