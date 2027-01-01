/**
 * Changing roles and assignments: the rules, then the one service call that
 * stores the change together with its `access_change` row.
 */
import { MedusaError, Modules } from "@medusajs/framework/utils"

import { completeGrid, isAccessArea, type AccessGrid } from "./areas"
import { GRANT_ABOVE_OWN_MESSAGE, mayGrantGrid, READY_MADE_MESSAGE, SELF_CHANGE_MESSAGE } from "./decide"
import { FULL_ACCESS_ROLE_ID, isReadyMadeRoleId, type AccessRoleView } from "./ready-made-roles"
import {
  accessService,
  activeUserIds,
  listRoleViews,
  loadSubjectRights,
  roleView,
  type AccessSubject,
} from "./rights"
import type AccessService from "../../modules/access/service"

const refuse = (message: string): never => {
  throw new MedusaError(MedusaError.Types.FORBIDDEN, message)
}
const invalid = (message: string): never => {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, message)
}

export const requireAccessService = (container: any): AccessService => {
  const service = accessService(container)
  if (!service) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Roles are not available on this server.")
  return service
}

const gridFromBody = (raw: Record<string, string>): AccessGrid => {
  const unknown = Object.keys(raw).filter((k) => !isAccessArea(k))
  if (unknown.length) invalid(`Unknown area: ${unknown.join(", ")}`)
  return completeGrid(raw)
}

export const saveCustomRole = async (
  container: any,
  actor: AccessSubject,
  input: { id?: string; name: string; description?: string | null; grid: Record<string, string> }
): Promise<AccessRoleView> => {
  const service = requireAccessService(container)
  if (input.id && isReadyMadeRoleId(input.id)) refuse(READY_MADE_MESSAGE)
  const grid = gridFromBody(input.grid)
  const mine = await loadSubjectRights(container, service, actor)
  if (!mayGrantGrid(mine.real, grid)) refuse(GRANT_ABOVE_OWN_MESSAGE)

  const name = input.name.trim()
  const taken = (await listRoleViews(service)).find(
    (r) => r.name.toLowerCase() === name.toLowerCase() && r.id !== input.id
  )
  if (taken) invalid(`There is already a role called "${taken.name}".`)

  const saved = await service.saveRole({ id: input.id, name, description: input.description ?? null, grid }, actor)
  return (await roleView(service, saved.id)) as AccessRoleView
}

export const removeCustomRole = async (container: any, actor: AccessSubject, id: string): Promise<void> => {
  const service = requireAccessService(container)
  if (isReadyMadeRoleId(id)) refuse(READY_MADE_MESSAGE)
  await service.removeRole(id, actor)
}

const subjectExists = async (container: any, subject: AccessSubject): Promise<boolean> => {
  if (subject.type === "user") {
    const users = container.resolve(Modules.USER)
    const rows = await users.listUsers({ id: [subject.id] }, { select: ["id"], take: 1 })
    return rows.length === 1
  }
  const keys = container.resolve(Modules.API_KEY)
  const rows = await keys.listApiKeys({ id: [subject.id] }, { select: ["id", "type"], take: 1 })
  return rows.length === 1 && rows[0].type === "secret"
}

export const assignRole = async (
  container: any,
  actor: AccessSubject,
  input: { subject: AccessSubject; role_id?: string | null; trial_role_id?: string | null }
) => {
  const service = requireAccessService(container)
  const self = actor.type === input.subject.type && actor.id === input.subject.id
  if (!(await subjectExists(container, input.subject))) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      input.subject.type === "user" ? "Staff user not found" : "Secret API key not found"
    )
  }
  const mine = await loadSubjectRights(container, service, actor)
  // Nobody changes the role that counts for themselves, in either direction.
  // One exception: while nobody holds Full access at all (a fresh install),
  // the first person may take it, or there would be no way to begin.
  const firstHolder = mine.via === "nobody_has_full_access" && input.role_id === FULL_ACCESS_ROLE_ID
  if (self && input.role_id !== undefined && !firstHolder) refuse(SELF_CHANGE_MESSAGE)
  for (const id of [input.role_id, input.trial_role_id]) {
    if (!id) continue
    const role = await roleView(service, id)
    if (!role) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Role not found")
    if (!mayGrantGrid(mine.real, role.grid, role.full_access)) refuse(GRANT_ABOVE_OWN_MESSAGE)
  }
  const row = await service.setAssignment(
    {
      subject: input.subject,
      role_id: input.role_id,
      trial_role_id: input.trial_role_id,
      activeUserIds: (ids) => activeUserIds(container, ids),
    },
    actor
  )
  return {
    subject_type: row.subject_type,
    subject_id: row.subject_id,
    role: await roleView(service, row.role_id),
    trial_role: await roleView(service, row.trial_role_id),
  }
}
