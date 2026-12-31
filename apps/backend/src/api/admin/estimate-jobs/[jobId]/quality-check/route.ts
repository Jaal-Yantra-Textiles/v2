/**
 * @route POST /admin/estimate-jobs/:jobId/quality-check — JYT decides a maker job's open check (#2753 QC)
 * @scope admin
 *
 * passed — on the producer's behalf. failed — the rule decides rework or money
 * back. failed + partial_credit — the work is kept; the credit comes off the
 * producer's bill and the maker's payout.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { decideEstimateJobCheck } from "../../../../../workflows/design-inquiries/estimate-job-quality-check"
import { readEstimateJob } from "../../lib/read-estimate-jobs"
import type { AdminEstimateJobCheckReq } from "../../validators"

export const POST = async (req: AuthenticatedMedusaRequest<AdminEstimateJobCheckReq>, res: MedusaResponse) => {
  const body = req.validatedBody
  const check = await decideEstimateJobCheck(req.scope, {
    job_id: req.params.jobId,
    result: body.result,
    outcome: body.outcome,
    credit_amount: body.credit_amount,
    notes: body.notes ?? null,
    photos: body.photos ?? null,
    failed_fabric_ids: body.failed_fabric_ids ?? null,
    failed_remedy: body.failed_remedy ?? null,
    decided_by: req.auth_context?.actor_id ?? null,
    decided_by_type: "admin",
  })
  res.status(201).json({ check, job: await readEstimateJob(req.scope, req.params.jobId) })
}
