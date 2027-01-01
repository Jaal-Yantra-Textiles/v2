import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { requireAccessService, saveCustomRole } from "../../../../lib/access/manage"
import { ACCESS_AREAS, ACCESS_LEVELS } from "../../../../lib/access/areas"
import { accessSubjectFromRequest, listRoleViews } from "../../../../lib/access/rights"
import type { AccessRoleBody } from "../validators"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const service = requireAccessService(req.scope)
  const roles = await listRoleViews(service)
  const held = (await service.listAccessAssignments({ subject_type: "user" }, { take: 1000 })) as any[]
  res.json({
    roles: roles.map((r) => ({
      ...r,
      people: held.filter((a) => a.role_id === r.id).length,
      on_trial: held.filter((a) => a.trial_role_id === r.id).length,
    })),
    areas: ACCESS_AREAS,
    levels: ACCESS_LEVELS,
  })
}

export const POST = async (req: MedusaRequest<AccessRoleBody>, res: MedusaResponse) => {
  const actor = accessSubjectFromRequest(req)
  if (!actor) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Sign in first")
  res.status(201).json({ role: await saveCustomRole(req.scope, actor, req.validatedBody) })
}
