/**
 * @route GET /admin/estimate-jobs/:jobId — one maker's estimate job (#2753 QC)
 * @scope admin
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { readEstimateJob } from "../lib/read-estimate-jobs"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const job = await readEstimateJob(req.scope, req.params.jobId)
  if (!job) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Estimate job not found")
  res.json({ estimate_job: job })
}
