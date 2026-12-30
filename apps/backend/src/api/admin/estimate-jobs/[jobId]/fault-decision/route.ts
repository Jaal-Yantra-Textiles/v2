/**
 * @route POST /admin/estimate-jobs/:jobId/fault-decision — JYT decides whose mistake a failed sample is
 * @scope admin
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { decideSampleFault } from "../../../../../workflows/design-inquiries/sample-fault"
import { readEstimateJob } from "../../lib/read-estimate-jobs"
import type { AdminSampleFaultDecisionReq } from "../../validators"

export const POST = async (req: AuthenticatedMedusaRequest<AdminSampleFaultDecisionReq>, res: MedusaResponse) => {
  const { maker_at_fault, reason } = req.validatedBody
  const decision = await decideSampleFault(req.scope, { job_id: req.params.jobId, maker_at_fault, reason, actor_id: req.auth_context?.actor_id ?? null })
  res.status(201).json({ decision, job: await readEstimateJob(req.scope, req.params.jobId) })
}
