/**
 * @route POST /partners/designs/:designId/estimate-requests/:requestId/accept
 *   — #2753 S2d: the producer takes one maker's FIRM estimate. Creates the
 *   producer's run and, under it, the maker's run at the agreed price, waiting
 *   for the maker to accept.
 * @scope partner (design OWNER; producer plan + firm estimate enforced in the workflow)
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { acceptEstimateWorkflow } from "../../../../../../../workflows/design-inquiries/accept-estimate"
import { linkDesignPartnerWorkflow } from "../../../../../../../workflows/designs/partner/link-design-to-partner"
import { assertPartnerOwnsDesign } from "../../../../helpers"
import type { PartnerAcceptEstimateReq } from "../../validators"

export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerAcceptEstimateReq> & {
    params: { designId: string; requestId: string }
  },
  res: MedusaResponse
) => {
  const { partner, design } = await assertPartnerOwnsDesign(req, req.params.designId)

  const { result } = await acceptEstimateWorkflow(req.scope).run({
    input: {
      producer_partner_id: partner.id,
      design_id: design.id,
      design_name: design.name ?? "your design",
      inquiry_id: req.params.requestId,
      response_id: req.validatedBody.response_id,
    },
  })

  // The maker now works this design: a full design link, not the prospect
  // view the request gave them. Same best-effort mirror as a self-serve
  // outsourced run.
  try {
    await linkDesignPartnerWorkflow(req.scope).run({
      input: { design_id: design.id, partners: [{ partner_id: result.accepted.maker_id }] },
    })
  } catch {
    /* non-fatal */
  }

  res.status(201).json({
    production_run: result.parent,
    maker_run: result.maker_run,
    accepted: result.accepted,
    notified: result.notified,
  })
}
