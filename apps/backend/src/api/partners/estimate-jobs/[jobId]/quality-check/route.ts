/**
 * @route POST /partners/estimate-jobs/:jobId/quality-check — the producer passes or fails a maker's work (#2753 QC)
 * @scope partner
 *
 * Failed → the maker reworks (up to two times); the third failure returns the
 * job's money to the producer. Only a job on the caller's own bill.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { decideEstimateJobCheck } from "../../../../../workflows/design-inquiries/estimate-job-quality-check"
import { getPartnerFromAuthContext } from "../../../helpers"
import type { PartnerEstimateJobCheckReq } from "../../validators"

export const POST = async (req: AuthenticatedMedusaRequest<PartnerEstimateJobCheckReq>, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  }
  const body = req.validatedBody
  const check = await decideEstimateJobCheck(req.scope, {
    job_id: req.params.jobId,
    result: body.result,
    notes: body.notes ?? null,
    photos: body.photos ?? null,
    failed_fabric_ids: body.failed_fabric_ids ?? null,
    failed_remedy: body.failed_remedy ?? null,
    decided_by: partner.id,
    decided_by_type: "partner",
    buyer_partner_id: partner.id,
  })
  res.status(201).json({ check })
}
