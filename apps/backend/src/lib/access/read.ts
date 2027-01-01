/** What the screens and the MCP tools read: me, the team, the watch report, the change log. */
import { Modules } from "@medusajs/framework/utils"

import { ACCESS_AREAS, ACCESS_LEVELS, gridWith } from "./areas"
import { effectiveAccessMode } from "./mode"
import { READY_MADE_STAFF_ROLES } from "./ready-made-roles"
import { fullAccessHolderNames, listRoleViews, loadSubjectRights, type AccessSubject } from "./rights"
import { requireAccessService } from "./manage"

const personName = (u: any): string =>
  [u?.first_name, u?.last_name].filter(Boolean).join(" ").trim() || u?.email || "Unknown"

/** "What can I do": the hook behind `useCan(area, level)`. */
export const accessMe = async (container: any, subject: AccessSubject) => {
  const service = requireAccessService(container)
  const rights = await loadSubjectRights(container, service, subject)
  const mode = effectiveAccessMode()
  const full = !!rights.real?.full_access
  return {
    mode,
    subject,
    role: rights.role ? { id: rights.role.id, name: rights.role.name } : null,
    trial_role: rights.trial_role ? { id: rights.trial_role.id, name: rights.trial_role.name } : null,
    full_access: full,
    via: rights.via,
    /** The grid the person's role gives them. */
    grid: rights.real?.grid ?? gridWith("none"),
    /**
     * What is really refused right now. In watch mode only the two locks are:
     * everything else still works whatever the grid says.
     */
    locks: { company: !full && mode !== "off", roles_and_keys: !full && mode !== "off" },
    enforced: mode === "on",
    ask: full ? [] : await fullAccessHolderNames(container, service),
    areas: ACCESS_AREAS,
    levels: ACCESS_LEVELS,
  }
}

export const accessTeam = async (container: any) => {
  const service = requireAccessService(container)
  const users = container.resolve(Modules.USER)
  const people = (await users.listUsers(
    {},
    { select: ["id", "email", "first_name", "last_name", "metadata", "created_at"], take: 500, order: { created_at: "ASC" } }
  )) as any[]
  const assignments = (await service.listAccessAssignments({ subject_type: "user" }, { take: 1000 })) as any[]
  const roles = await listRoleViews(service)
  const roleName = (id: string | null) => (id ? roles.find((r) => r.id === id)?.name ?? "Deleted role" : null)
  const byUser = new Map(assignments.map((a) => [a.subject_id, a]))
  const active = people.filter((u) => u?.metadata?.suspended !== true)
  const holders = active.filter((u) => byUser.get(u.id)?.role_id === READY_MADE_STAFF_ROLES[0].id)
  return {
    mode: effectiveAccessMode(),
    /** Nobody holds Full access yet: everyone counts as Full access until someone does. */
    nobody_has_full_access: holders.length === 0,
    people: people.map((u) => {
      const a = byUser.get(u.id)
      return {
        id: u.id,
        name: personName(u),
        email: u.email,
        suspended: u?.metadata?.suspended === true,
        role_id: a?.role_id ?? null,
        role_name: roleName(a?.role_id ?? null),
        trial_role_id: a?.trial_role_id ?? null,
        trial_role_name: roleName(a?.trial_role_id ?? null),
        only_full_access_holder: holders.length === 1 && holders[0].id === u.id,
      }
    }),
  }
}

const daysAgo = (days: number): string => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)

/** What trial roles would have refused (and what the locks did refuse), newest days first. */
export const accessWatchReport = async (container: any, input: { days?: number; subject_id?: string }) => {
  const service = requireAccessService(container)
  const days = Math.min(Math.max(Number(input.days) || 7, 1), 90)
  const rows = (await service.listAccessRefusals(
    { day: { $gte: daysAgo(days - 1) }, ...(input.subject_id ? { subject_id: input.subject_id } : {}) } as any,
    { take: 2000, order: { day: "DESC", count: "DESC" } }
  )) as any[]
  const users = container.resolve(Modules.USER)
  const ids = [...new Set(rows.filter((r) => r.subject_type === "user").map((r) => r.subject_id))]
  const people = ids.length
    ? ((await users.listUsers({ id: ids }, { select: ["id", "email", "first_name", "last_name"], take: ids.length })) as any[])
    : []
  const names = new Map(people.map((u) => [u.id, personName(u)]))
  const roles = await listRoleViews(service)
  const areaLabel = (id: string) => ACCESS_AREAS.find((a) => a.id === id)?.label ?? "Not in any area yet"
  return {
    mode: effectiveAccessMode(),
    days,
    total: rows.reduce((n, r) => n + Number(r.count || 0), 0),
    rows: rows.map((r) => ({
      subject_type: r.subject_type,
      subject_id: r.subject_id,
      person: r.subject_type === "user" ? names.get(r.subject_id) ?? "Removed user" : "API key",
      role_id: r.role_id,
      role_name: roles.find((x) => x.id === r.role_id)?.name ?? null,
      method: r.method,
      route: `/admin/${r.route}`,
      area: r.area,
      area_label: areaLabel(r.area),
      level_needed: r.level_needed,
      day: r.day,
      count: r.count,
      blocked: r.blocked,
      last_at: r.last_at,
    })),
  }
}

export const accessChanges = async (container: any, input: { limit?: number; offset?: number }) => {
  const service = requireAccessService(container)
  const take = Math.min(Math.max(Number(input.limit) || 50, 1), 200)
  const skip = Math.max(Number(input.offset) || 0, 0)
  const [rows, count] = await service.listAndCountAccessChanges({}, { take, skip, order: { created_at: "DESC" } })
  const users = container.resolve(Modules.USER)
  const ids = [
    ...new Set(
      (rows as any[]).flatMap((r) => [r.actor_type === "user" ? r.actor_id : null, r.subject_type === "user" ? r.subject_id : null]).filter(Boolean)
    ),
  ] as string[]
  const people = ids.length
    ? ((await users.listUsers({ id: ids }, { select: ["id", "email", "first_name", "last_name"], take: ids.length })) as any[])
    : []
  const names = new Map(people.map((u) => [u.id, personName(u)]))
  const roles = await listRoleViews(service)
  const roleName = (id: string | null) => (id ? roles.find((r) => r.id === id)?.name ?? "Deleted role" : null)
  return {
    count,
    limit: take,
    offset: skip,
    changes: (rows as any[]).map((r) => ({
      id: r.id,
      at: r.created_at,
      by: r.actor_type === "user" ? names.get(r.actor_id) ?? "Removed user" : r.actor_type === "system" ? "System (first set-up)" : "API key",
      action: r.action,
      person: r.subject_type === "user" ? names.get(r.subject_id) ?? "Removed user" : r.subject_type === "api_key" ? "API key" : null,
      subject_id: r.subject_id,
      role_name: roleName(r.role_id) ?? r.detail?.after?.name ?? r.detail?.before?.name ?? null,
      role_before: roleName(r.role_before),
      role_after: roleName(r.role_after),
      trial_before: roleName(r.trial_before),
      trial_after: roleName(r.trial_after),
    })),
  }
}
