/**
 * @route POST /partners/designs/:designId/estimate-requests/:requestId/accept
 *   — #2753 S2d/S2e: the producer takes one maker's FIRM estimate and pays for
 *   it. Puts the job on a producer bill and returns it with the PayU link; the
 *   maker gets the job once PayU confirms the deposit (or the full amount).
 * @scope partner (design OWNER; producer plan + firm estimate enforced in the workflow)
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { acceptEstimateWorkflow } from "../../../../../../../workflows/design-inquiries/accept-estimate"
import { readPurchaseBill } from "../../../../../purchase-bills/lib/read-bill"
import { assertPartnerOwnsDesign } from "../../../../helpers"
import type { PartnerAcceptEstimateReq } from "../../validators"

export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerAcceptEstimateReq> & {
    params: { designId: string; requestId: string }
  },
  res: MedusaResponse
) => {
  const { partner, design } = await assertPartnerOwnsDesign(req, req.params.designId)
  const body = req.validatedBody

  const { result } = await acceptEstimateWorkflow(req.scope).run({
    input: {
      producer_partner_id: partner.id,
      design_id: design.id,
      inquiry_id: req.params.requestId,
      response_id: body.response_id,
      payment_mode: body.payment_mode,
      deposit_pct: body.deposit_pct,
      task_template_ids: body.task_template_ids ?? null,
      jyt_material_line_ids: body.jyt_material_line_ids ?? null,
      purchase_ids: body.purchase_ids ?? null,
      expected_amount: body.expected_amount ?? null,
      maker_fabric_offer_id: body.maker_fabric_offer_id ?? null,
      courier_terms_shown: body.courier_terms_shown,
      expected_inspection_amount: body.expected_inspection_amount ?? null,
    },
  })

  const bill = await readPurchaseBill(req.scope, partner.id, result.bill_id)
  res.status(201).json({ accepted: result.accepted, job_id: result.job_id, bill, fabric_waiting: result.fabric_waiting })
}
