import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { sdk } from "../../lib/config"

/** JYT's own roles and permissions: see `src/lib/access/` on the server. */

export const ACCESS_LEVELS = ["none", "view", "manage", "approve"] as const
export type AccessLevel = (typeof ACCESS_LEVELS)[number]

export const ACCESS_LEVEL_LABELS: Record<AccessLevel, string> = {
  none: "No access",
  view: "View",
  manage: "Manage",
  approve: "Approve",
}

export const ACCESS_LEVEL_HINTS: Record<AccessLevel, string> = {
  none: "Cannot open it.",
  view: "Can look, cannot change.",
  manage: "Can do the daily work.",
  approve: "Can also refund, pay out, change prices and delete.",
}

export type AccessAreaInfo = { id: string; label: string; hint: string }
export type AccessGrid = Record<string, AccessLevel>

export type AccessRole = {
  id: string
  name: string
  description: string | null
  ready_made: boolean
  full_access: boolean
  grid: AccessGrid
  people?: number
  on_trial?: number
}

export type AccessMe = {
  mode: "off" | "watch" | "on"
  subject: { type: string; id: string }
  role: { id: string; name: string } | null
  trial_role: { id: string; name: string } | null
  full_access: boolean
  grid: AccessGrid
  locks: { company: boolean; roles_and_keys: boolean }
  enforced: boolean
  ask: string[]
  areas: AccessAreaInfo[]
}

export type AccessPerson = {
  id: string
  name: string
  email: string
  suspended: boolean
  role_id: string | null
  role_name: string | null
  trial_role_id: string | null
  trial_role_name: string | null
  only_full_access_holder: boolean
}

export type AccessTeam = { mode: "off" | "watch" | "on"; nobody_has_full_access: boolean; people: AccessPerson[] }

export type AccessWatchRow = {
  subject_id: string
  person: string
  role_name: string | null
  method: string
  route: string
  area: string
  area_label: string
  level_needed: string
  day: string
  count: number
  blocked: boolean
}

export type AccessChangeRow = {
  id: string
  at: string
  by: string
  action: string
  person: string | null
  role_name: string | null
  role_before: string | null
  role_after: string | null
  trial_before: string | null
  trial_after: string | null
}

const KEY = "jyt-access"
const get = <T,>(path: string, query?: Record<string, any>) => sdk.client.fetch<T>(path, { method: "GET", query })

export const useAccessMe = () =>
  useQuery({ queryKey: [KEY, "me"], queryFn: () => get<{ access: AccessMe }>("/admin/access/me"), staleTime: 30_000 })

const RANK: Record<string, number> = { none: 0, view: 1, manage: 2, approve: 3 }

/**
 * May the signed-in person do this? For hiding actions in OUR pages and
 * widgets. While roles are only being watched, everything is shown except
 * what the two locks really refuse.
 *
 * `undefined` while loading: render a skeleton, not a hidden button.
 */
export const useCan = (area: string, level: Exclude<AccessLevel, "none">): boolean | undefined => {
  const { data } = useAccessMe()
  const me = data?.access
  if (!me) return undefined
  if (me.full_access || me.mode === "off") return true
  if (!me.enforced) {
    if (area === "company") return !me.locks.company
    return true
  }
  return (RANK[me.grid[area]] ?? 0) >= RANK[level]
}

export const useAccessRoles = () =>
  useQuery({
    queryKey: [KEY, "roles"],
    queryFn: () => get<{ roles: AccessRole[]; areas: AccessAreaInfo[] }>("/admin/access/roles"),
  })

export const useAccessTeam = () => useQuery({ queryKey: [KEY, "team"], queryFn: () => get<AccessTeam>("/admin/access/team") })

export const useAccessWatchReport = (days: number) =>
  useQuery({
    queryKey: [KEY, "watch", days],
    queryFn: () => get<{ mode: string; days: number; total: number; rows: AccessWatchRow[] }>("/admin/access/watch-report", { days }),
  })

export const useAccessChanges = () =>
  useQuery({
    queryKey: [KEY, "changes"],
    queryFn: () => get<{ count: number; changes: AccessChangeRow[] }>("/admin/access/changes", { limit: 50 }),
  })

const useInvalidate = () => {
  const client = useQueryClient()
  return () => client.invalidateQueries({ queryKey: [KEY] })
}

export type SaveRolePayload = { id?: string; name: string; description?: string | null; grid: AccessGrid }

export const useSaveAccessRole = () => {
  const done = useInvalidate()
  return useMutation({
    mutationFn: ({ id, ...body }: SaveRolePayload) =>
      sdk.client.fetch<{ role: AccessRole }>(id ? `/admin/access/roles/${id}` : "/admin/access/roles", { method: "POST", body }),
    onSuccess: done,
  })
}

export const useDeleteAccessRole = () => {
  const done = useInvalidate()
  return useMutation({
    mutationFn: (id: string) => sdk.client.fetch(`/admin/access/roles/${id}`, { method: "DELETE" }),
    onSuccess: done,
  })
}

export const useAssignAccessRole = () => {
  const done = useInvalidate()
  return useMutation({
    mutationFn: (body: { subject_id: string; role_id?: string | null; trial_role_id?: string | null }) =>
      sdk.client.fetch("/admin/access/assignments", { method: "POST", body: { subject_type: "user", ...body } }),
    onSuccess: done,
  })
}
