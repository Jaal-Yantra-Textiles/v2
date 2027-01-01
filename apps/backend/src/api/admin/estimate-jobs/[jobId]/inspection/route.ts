/**
 * @route POST /admin/estimate-jobs/:jobId/inspection — JYT's report on pieces
 *   the producer paid us to inspect: passed or failed, photos, measurements and
 *   a note. The producer gets it and decides; nothing is decided here.
 * @scope admin
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { recordJytInspectionWorkflow } from "../../../../../workflows/design-inquiries/record-jyt-inspection"
import { readEstimateJob } from "../../lib/read-estimate-jobs"
import type { AdminInspectionReportReq } from "../../validators"

export const POST = async (req: AuthenticatedMedusaRequest<AdminInspectionReportReq>, res: MedusaResponse) => {
  const { result } = await recordJytInspectionWorkflow(req.scope).run({
    input: { ...req.validatedBody, job_id: req.params.jobId, decided_by: req.auth_context?.actor_id ?? null },
  })
  res.status(201).json({ report_id: result.report_id, job: await readEstimateJob(req.scope, req.params.jobId) })
}
