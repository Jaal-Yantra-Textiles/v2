/**
 * Who is calling, and what their role lets them do. Read fresh on every
 * call: a cached permission would keep working after it was taken away.
 */
import { Modules } from "@medusajs/framework/utils"

import { completeGrid } from "./areas"
import type { RoleRights } from "./decide"
import { FULL_ACCESS_ROLE_ID, readyMadeRole, READY_MADE_STAFF_ROLES, type AccessRoleView } from "./ready-made-roles"
import { staffIsSuspended } from "../access-guards"
import { ACCESS_MODULE } from "../../modules/access"
import type AccessService from "../../modules/access/service"

export type AccessSubject = { type: "user" | "api_key"; id: string }

/**
 * The subject behind a request. A connected app (OAuth token) is the user's
 * own login, so it is the user. Partner logins are a later phase.
 *
 * The shared "who is the person" helper (`src/lib/partner-actor.ts`) answers
 * for partner requests. Staff requests need only the two fields read here;
 * fold this into that helper when partner roles are built.
 */
export const accessSubjectFromRequest = (req: any): AccessSubject | null => {
  const ctx = req?.auth_context
  const id = ctx?.actor_id
  if (typeof id !== "string" || !id) return null
  if (ctx.actor_type === "user") return { type: "user", id }
  if (ctx.actor_type === "api-key") return { type: "api_key", id }
  return null
}

export const accessService = (container: any): AccessService | null => {
  try {
    return container.resolve(ACCESS_MODULE) as AccessService
  } catch {
    return null
  }
}

/** A role by id: ready-made from code, otherwise a custom row. */
export const roleView = async (service: AccessService, id: string | null | undefined): Promise<AccessRoleView | null> => {
  if (!id) return null
  const ready = readyMadeRole(id)
  if (ready) return ready
  const custom = await service.customRole(id)
  if (!custom) return null
  return {
    id: custom.role.id,
    name: custom.role.name,
    description: custom.role.description ?? null,
    side: custom.role.side === "partner" ? "partner" : "staff",
    ready_made: false,
    full_access: false,
    grid: completeGrid(custom.grid),
  }
}

export const listRoleViews = async (service: AccessService): Promise<AccessRoleView[]> => {
  const rows = (await service.listAccessRoles({ side: "staff" }, { order: { name: "ASC" } })) as any[]
  const custom = await Promise.all(rows.map((r) => roleView(service, r.id)))
  return [...READY_MADE_STAFF_ROLES, ...(custom.filter(Boolean) as AccessRoleView[])]
}

const toRights = (role: AccessRoleView | null): RoleRights | null =>
  role ? { role_id: role.id, full_access: role.full_access, grid: role.grid } : null

/**
 * Users out of `ids` that exist and are not suspended. "Suspended" is asked
 * of the one shared check (`staffIsSuspended`), the same one that refuses a
 * suspended person's own requests.
 */
export const activeUserIds = async (container: any, ids: string[]): Promise<string[]> => {
  if (!ids.length) return []
  const users = container.resolve(Modules.USER)
  const rows = (await users.listUsers({ id: ids }, { select: ["id"], take: ids.length })) as any[]
  const checked = await Promise.all(
    rows.map(async (u) => ((await staffIsSuspended(container, { actor_type: "user", actor_id: u.id })) ? null : (u.id as string)))
  )
  return checked.filter((id): id is string => !!id)
}

/** Staff users who hold Full access and can sign in. */
export const fullAccessHolderIds = async (container: any, service: AccessService): Promise<string[]> => {
  const rows = (await service.listAccessAssignments({ subject_type: "user", role_id: FULL_ACCESS_ROLE_ID })) as any[]
  return activeUserIds(container, rows.map((r) => r.subject_id))
}

export type SubjectRights = {
  subject: AccessSubject
  /** Where the rights come from. */
  via: "own_role" | "key_creator" | "nobody_has_full_access" | "none"
  real: RoleRights | null
  trial: RoleRights | null
  role: AccessRoleView | null
  trial_role: AccessRoleView | null
}

/**
 * A key with its own role uses it. Otherwise it follows the person who made
 * it: their role as it is NOW, and nothing once they are suspended or gone.
 */
const keyCreatorId = async (container: any, keyId: string): Promise<string | null> => {
  try {
    const keys = container.resolve(Modules.API_KEY)
    const [key] = await keys.listApiKeys({ id: keyId }, { select: ["id", "created_by"], take: 1 })
    const creator = key?.created_by
    if (typeof creator !== "string" || !creator) return null
    const [active] = await activeUserIds(container, [creator])
    return active ?? null
  } catch {
    return null
  }
}

export const loadSubjectRights = async (container: any, service: AccessService, subject: AccessSubject): Promise<SubjectRights> => {
  let via: SubjectRights["via"] = "own_role"
  let assignment = await service.assignmentFor(subject)
  if (subject.type === "api_key" && !assignment?.role_id) {
    const creator = await keyCreatorId(container, subject.id)
    const theirs = creator ? await service.assignmentFor({ type: "user", id: creator }) : null
    // A key follows its maker's real role only, never their trial role.
    assignment = theirs ? { ...theirs, trial_role_id: null } : null
    via = "key_creator"
  }
  let role = await roleView(service, assignment?.role_id)
  const trial_role = await roleView(service, assignment?.trial_role_id)
  if (!role) via = "none"

  // A fresh install has no Full access holder yet. Until somebody holds it,
  // every staff user counts as Full access; otherwise nobody could ever
  // hand the first role out. The last holder cannot lose it, so this state
  // does not come back once it has been left.
  if (!role?.full_access && subject.type === "user") {
    const holders = await fullAccessHolderIds(container, service)
    if (!holders.length) {
      role = readyMadeRole(FULL_ACCESS_ROLE_ID)
      via = "nobody_has_full_access"
    }
  }
  return { subject, via, real: toRights(role), trial: toRights(trial_role), role, trial_role }
}

/** Names to put in "Ask …". */
export const fullAccessHolderNames = async (container: any, service: AccessService): Promise<string[]> => {
  const ids = await fullAccessHolderIds(container, service)
  if (!ids.length) return []
  const users = container.resolve(Modules.USER)
  const rows = (await users.listUsers({ id: ids }, { select: ["id", "first_name", "last_name", "email"], take: 5 })) as any[]
  return rows.map((u) => [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || u.email).filter(Boolean)
}
