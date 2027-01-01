import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { removeCustomRole, requireAccessService, saveCustomRole } from "../../../../../lib/access/manage"
import { accessSubjectFromRequest, roleView } from "../../../../../lib/access/rights"
import type { AccessRoleBody } from "../../validators"

const actorOf = (req: MedusaRequest) => {
  const actor = accessSubjectFromRequest(req)
  if (!actor) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Sign in first")
  return actor
}

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const role = await roleView(requireAccessService(req.scope), req.params.id)
  if (!role) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Role not found")
  res.json({ role })
}

export const POST = async (req: MedusaRequest<AccessRoleBody>, res: MedusaResponse) => {
  res.json({ role: await saveCustomRole(req.scope, actorOf(req), { ...req.validatedBody, id: req.params.id }) })
}

export const DELETE = async (req: MedusaRequest, res: MedusaResponse) => {
  await removeCustomRole(req.scope, actorOf(req), req.params.id)
  res.json({ id: req.params.id, object: "access_role", deleted: true })
}
