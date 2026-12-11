import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { createDyeJobDraft } from "../../../../workflows/dye-jobs/dye-job"
import type { AdminCreateDyeJobDraftReq } from "../validators"

/**
 * #2766 — save a dye job as a draft: the fabric, where it is and how much.
 * Nothing moves and no dyer is told until it is sent (`/:id/send`).
 */
export const POST = async (req: AuthenticatedMedusaRequest<AdminCreateDyeJobDraftReq>, res: MedusaResponse) => {
  const dye_job = await createDyeJobDraft(req.scope, req.validatedBody)
  res.status(201).json({ dye_job })
}
