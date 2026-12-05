/**
 * @route GET /admin/estimate-jobs — makers' estimate jobs and where each stands (#2753 QC)
 * @scope admin
 *
 * Filter by `state` (awaiting_payment · with_maker · awaiting_check · rework ·
 * checked · cancelled), producer or maker. Each row says what holds the
 * maker's payout, if anything.
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listEstimateJobs } from "./lib/read-estimate-jobs"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const q = (req as any).validatedQuery ?? req.query ?? {}
  const jobs = await listEstimateJobs(req.scope, {
    state: q.state,
    buyer_partner_id: q.buyer_partner_id,
    maker_partner_id: q.maker_partner_id,
    limit: q.limit ? Number(q.limit) : 50,
  })
  res.json({ estimate_jobs: jobs, count: jobs.length })
}
