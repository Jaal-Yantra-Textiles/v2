/**
 * The decision itself, with no database and no request in sight, so every
 * rule can be tested on its own.
 */
import {
  accessAreaLabel,
  accessLevelAllows,
  accessLevelRank,
  ACCESS_AREA_IDS,
  type AccessGrid,
  type AccessLevel,
  type AccessMode,
} from "./areas"
import { lockFor, placeAdminRoute, type AccessLock, type RoutePlace } from "./route-areas"

export type RoleRights = { role_id: string | null; full_access: boolean; grid: AccessGrid | null }

/** What a role may do at one route. */
export const roleAllows = (rights: RoleRights | null, place: RoutePlace): boolean => {
  if (place.kind === "open") return true
  if (!rights) return false
  if (rights.full_access) return true
  // A route nobody has placed: Full access only.
  if (place.kind === "unmapped") return false
  return accessLevelAllows(rights.grid?.[place.area], place.level)
}

export type AccessVerdict = {
  /** Refuse the request. */
  refuse: boolean
  /** Record it in the watch report (whether or not it is refused). */
  record: boolean
  /** The role that was judged for the record. */
  judged_role_id: string | null
  lock: AccessLock | null
  place: RoutePlace
}

/**
 * off   → nothing, ever.
 * watch → only the two locks refuse (judged on the REAL role); everything
 *         else passes, and what the TRIAL role would have refused is recorded.
 * on    → the real role decides every route.
 */
export const decideAccess = (input: {
  mode: AccessMode
  method: string
  rel: string
  real: RoleRights | null
  trial: RoleRights | null
}): AccessVerdict => {
  const place = placeAdminRoute(input.method, input.rel)
  const lock = lockFor(input.method, input.rel)
  const none: AccessVerdict = { refuse: false, record: false, judged_role_id: null, lock, place }
  if (input.mode === "off" || place.kind === "open") return none

  const realOk = roleAllows(input.real, place)
  if (input.mode === "on") {
    return { ...none, refuse: !realOk, record: !realOk, judged_role_id: input.real?.role_id ?? null }
  }
  // watch
  if (lock && !input.real?.full_access) {
    return { ...none, refuse: true, record: true, judged_role_id: input.real?.role_id ?? null }
  }
  if (input.trial && !roleAllows(input.trial, place)) {
    return { ...none, record: true, judged_role_id: input.trial.role_id }
  }
  return none
}

/** "Asha Example or Ravi Example": who to ask. */
export const askWhom = (names: string[]): string => {
  const list = names.filter(Boolean).slice(0, 3)
  if (!list.length) return "a person with Full access"
  if (list.length === 1) return list[0]
  return `${list.slice(0, -1).join(", ")} or ${list[list.length - 1]}`
}

export const refusalMessage = (place: RoutePlace, lock: AccessLock | null, names: string[]): string => {
  if (lock === "roles_and_keys") {
    return `Only a person with Full access can change roles, access scopes, API keys or connected apps. Ask ${askWhom(names)}.`
  }
  const what = place.kind === "area" ? accessAreaLabel(place.area) : "this part of the admin"
  return `You don't have access to ${what}. Ask ${askWhom(names)}.`
}

/**
 * May this actor hand out this grid? Never more than they hold themselves:
 * otherwise a person with Team could make a role with Money and take it.
 */
export const mayGrantGrid = (actor: RoleRights | null, grid: AccessGrid, fullAccess = false): boolean => {
  if (!actor) return false
  if (actor.full_access) return true
  if (fullAccess) return false
  return ACCESS_AREA_IDS.every((a) => accessLevelRank(grid[a]) <= accessLevelRank(actor.grid?.[a]))
}

export const SELF_CHANGE_MESSAGE = "You cannot change your own role. Ask another person with Full access."
export const GRANT_ABOVE_OWN_MESSAGE = "You cannot give a role that reaches further than your own."
export const READY_MADE_MESSAGE = "A ready-made role cannot be changed. Copy it to a new role instead."

export type { AccessLevel }
