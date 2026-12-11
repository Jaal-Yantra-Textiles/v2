import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { discardDyeJobDraft, getDyeJob } from "../../../../workflows/dye-jobs/dye-job"
import { dyePayoutHold } from "../../../../workflows/dye-jobs/lib/dye-job-rules"

/** #2766 — one dye job (by its production run id). */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const job = await getDyeJob(req.scope, req.params.id)
  res.json({ dye_job: { ...job, payout_hold: job.draft ? null : dyePayoutHold(job.dye_job as any) } })
}

/** Discard a draft nobody has sent. A sent job is refused (cancel the run instead). */
export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const out = await discardDyeJobDraft(req.scope, req.params.id)
  res.json(out)
}
