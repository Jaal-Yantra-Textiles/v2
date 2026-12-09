import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { recordDyeJobCheck } from "../../../../../workflows/dye-jobs/dye-job"
import type { AdminDyeJobCheckReq } from "../../validators"

/** #2766 — record the check on the dyed fabric. Pass releases the dyer's pay. */
export const POST = async (req: AuthenticatedMedusaRequest<AdminDyeJobCheckReq>, res: MedusaResponse) => {
  const out = await recordDyeJobCheck(req.scope, req.params.id, {
    ...req.validatedBody,
    by: req.auth_context?.actor_id ?? null,
  })
  res.json(out)
}
