import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { settleDyeJob } from "../../../../../workflows/dye-jobs/dye-job"

/**
 * #2766 — retry the stock swap of a completed dye job that could not settle
 * (e.g. the fabric was counted in at the dyer's unit after completion).
 * Moves stock at most once per job.
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const out = await settleDyeJob(req.scope, req.params.id)
  res.json(out)
}
