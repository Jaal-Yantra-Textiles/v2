import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { createDyeJob, listDyeJobs } from "../../../workflows/dye-jobs/dye-job"
import type { AdminCreateDyeJobReq } from "./validators"

/** #2766 — dye jobs: list (GET) and send fabric to a dyer (POST). */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const q: any = req.query ?? {}
  const dye_jobs = await listDyeJobs(req.scope, {
    partner_id: typeof q.partner_id === "string" ? q.partner_id : undefined,
    status: typeof q.status === "string" ? q.status : undefined,
  })
  res.json({ dye_jobs, count: dye_jobs.length })
}

export const POST = async (req: AuthenticatedMedusaRequest<AdminCreateDyeJobReq>, res: MedusaResponse) => {
  const body = req.validatedBody
  const dye_job = await createDyeJob(req.scope, { ...body, acting_user_id: req.auth_context?.actor_id ?? null })
  res.status(201).json({ dye_job })
}
