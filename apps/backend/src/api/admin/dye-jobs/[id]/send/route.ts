import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendDyeJob } from "../../../../../workflows/dye-jobs/dye-job"
import type { AdminSendDyeJobReq } from "../../validators"

/**
 * #2766 — send a draft dye job: choose the dyer, the colour and the pay. Lends
 * the fabric to the dyer and messages them (WhatsApp + bell).
 */
export const POST = async (req: AuthenticatedMedusaRequest<AdminSendDyeJobReq>, res: MedusaResponse) => {
  const dye_job = await sendDyeJob(req.scope, req.params.id, {
    ...req.validatedBody,
    acting_user_id: req.auth_context?.actor_id ?? null,
  })
  res.json({ dye_job })
}
