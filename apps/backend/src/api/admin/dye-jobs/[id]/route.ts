import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getDyeJob } from "../../../../workflows/dye-jobs/dye-job"
import { dyePayoutHold } from "../../../../workflows/dye-jobs/lib/dye-job-rules"

/** #2766 — one dye job (by its production run id). Read only. */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const job = await getDyeJob(req.scope, req.params.id)
  res.json({ dye_job: { ...job, payout_hold: dyePayoutHold(job.dye_job) } })
}
