import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { assignRole } from "../../../../lib/access/manage"
import { accessSubjectFromRequest } from "../../../../lib/access/rights"
import type { AccessAssignmentBody } from "../validators"

/** Give a staff user (or a secret API key) a role, a trial role, or both. */
export const POST = async (req: MedusaRequest<AccessAssignmentBody>, res: MedusaResponse) => {
  const actor = accessSubjectFromRequest(req)
  if (!actor) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Sign in first")
  const body = req.validatedBody
  const assignment = await assignRole(req.scope, actor, {
    subject: { type: body.subject_type, id: body.subject_id },
    role_id: body.role_id,
    trial_role_id: body.trial_role_id,
  })
  res.json({ assignment })
}
