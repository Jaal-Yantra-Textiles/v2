/**
 * Who is the PERSON behind a partner request, and what may they do to the team?
 *
 * A partner token carries the PARTNER's id (`actor_id`): every login of a
 * partner looks the same to `authenticate`. The person is found from the
 * sign-in itself (`auth_identity_id`): its email, else its phone number,
 * matched against the partner's team rows (`partner_admin`).
 *
 * This file is the one place that does that lookup. It answers three things:
 *   - is this login switched off (`is_active = false`)?  -> refused everywhere
 *   - who acted (`actedBy`)?                              -> written on records
 *   - may they change the team (owner rules below)?
 *
 * It knows nothing about scoped roles or permissions; a roles system can build
 * on `PartnerActor` without changing the callers.
 *
 * Cost per request: the login's email and phone are remembered in this
 * process for a few minutes (they change when a person changes their phone,
 * which is rare), so a request costs ONE indexed read: the partner's team
 * rows by `partner_id`. `is_active` and `role` are never remembered: a login
 * that is switched off is refused on its very next request.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

export const PARTNER_ROLES = ["owner", "admin", "manager"] as const
export type PartnerRole = (typeof PARTNER_ROLES)[number]

export const LOGIN_SWITCHED_OFF_CODE = "login_switched_off"
export const LOGIN_SWITCHED_OFF_MESSAGE =
  "Your access to this account has been switched off. Ask the account owner to switch it back on."
export const OWNER_ONLY_MESSAGE = "Only the account owner can add people or change their access."
export const ROLE_ABOVE_OWN_MESSAGE = "You cannot give someone a role above your own."
export const LAST_OWNER_MESSAGE = "This is the only owner. Make someone else an owner first."
export const SELF_SWITCH_OFF_MESSAGE = "You cannot switch off your own access."
export const TEAM_MEMBER_NOT_FOUND_MESSAGE = "Team member not found"

/** Sign-in providers whose `entity_id` is a phone number. Anything that is not `emailpass`. */
const EMAIL_PROVIDER = "emailpass"

export type PartnerTeamRow = {
  id: string
  email?: string | null
  phone?: string | null
  first_name?: string | null
  last_name?: string | null
  role?: string | null
  is_active?: boolean | null
  created_at?: Date | string | null
}

export type LoginIdentity = { provider?: string | null; entity_id?: string | null }

export type PartnerActor = {
  partner_id: string
  auth_identity_id: string | null
  /** The team row behind this login. Null: the login matches no team row. */
  admin: PartnerTeamRow | null
  /** True when this person may do owner-only things (see `actingOwnerId`). */
  acts_as_owner: boolean
  /** The partner's team rows as read for this request. */
  team: PartnerTeamRow[]
}

// ───────────────────────────── pure rules ─────────────────────────────

/**
 * A role as typed by a caller -> one of ours, or null. Case and surrounding
 * spaces are forgiven; anything else ("Owner " is fine, "super-owner" is not)
 * is refused by the caller.
 */
export const normalizePartnerRole = (value: unknown): PartnerRole | null => {
  if (typeof value !== "string") return null
  const role = value.trim().toLowerCase()
  return (PARTNER_ROLES as readonly string[]).includes(role) ? (role as PartnerRole) : null
}

const RANK: Record<PartnerRole, number> = { manager: 1, admin: 2, owner: 3 }

/** May someone holding `own` hand out `wanted`? Never a role above their own. */
export const mayGrantRole = (own: unknown, wanted: unknown): boolean => {
  const a = normalizePartnerRole(own)
  const b = normalizePartnerRole(wanted)
  return !!a && !!b && RANK[b] <= RANK[a]
}

/**
 * Which team row a sign-in belongs to: its email first, else a phone number.
 * Same order everywhere a partner signs in (refresh, SSO, OAuth, last seen).
 */
export const matchTeamRow = <T extends { email?: string | null; phone?: string | null }>(
  team: (T | null | undefined)[] | null | undefined,
  logins: (LoginIdentity | null | undefined)[] | null | undefined
): T | null => {
  const rows = (team ?? []).filter((r): r is T => !!r)
  const identities = (logins ?? []).filter((p): p is LoginIdentity => !!p)
  const email = identities.find((p) => p.provider === EMAIL_PROVIDER)?.entity_id?.toLowerCase?.()
  if (email) {
    const byEmail = rows.find((a) => a.email?.toLowerCase?.() === email)
    if (byEmail) return byEmail
  }
  for (const identity of identities) {
    if (identity.provider === EMAIL_PROVIDER || !identity.entity_id) continue
    const byPhone = rows.find((a) => !!a.phone && a.phone === identity.entity_id)
    if (byPhone) return byPhone
  }
  return null
}

const isActive = (row: PartnerTeamRow) => row.is_active !== false
const isOwner = (row: PartnerTeamRow) => normalizePartnerRole(row.role) === "owner"
const createdMs = (row: PartnerTeamRow) => {
  const ms = row.created_at ? new Date(row.created_at as any).getTime() : NaN
  return Number.isFinite(ms) ? ms : Number.MAX_SAFE_INTEGER
}

export const activeOwners = (team: PartnerTeamRow[]) => team.filter((r) => isActive(r) && isOwner(r))

/**
 * A partner with no active owner (old data: partners made before the role was
 * ever looked at) must not be locked out of its own team page. Until an
 * active owner exists, the EARLIEST-CREATED active team member stands in as
 * owner. Null when the partner has an active owner, or nobody active at all.
 * Nothing is written: the stand-in ends the moment a real owner is set.
 */
export const actingOwnerId = (team: PartnerTeamRow[]): string | null => {
  if (activeOwners(team).length > 0) return null
  const active = team.filter(isActive)
  if (!active.length) return null
  return [...active].sort((a, b) => createdMs(a) - createdMs(b) || (a.id < b.id ? -1 : 1))[0].id
}

/** May this team member do owner-only things? */
export const actsAsOwner = (team: PartnerTeamRow[], adminId: string | null | undefined): boolean => {
  if (!adminId) return false
  const row = team.find((r) => r.id === adminId)
  if (!row || !isActive(row)) return false
  return isOwner(row) || actingOwnerId(team) === adminId
}

export type TeamVerdict = { ok: true } | { ok: false; status: 400 | 403 | 404; message: string }

/** May `actorId` add a team member with `role`? */
export const teamAddVerdict = (input: {
  team: PartnerTeamRow[]
  actorId: string | null | undefined
  role: unknown
}): TeamVerdict => {
  if (!actsAsOwner(input.team, input.actorId)) {
    return { ok: false, status: 403, message: OWNER_ONLY_MESSAGE }
  }
  // Whoever acts as owner holds the top role, so this cannot refuse today.
  // It is the rule a lower role will meet once roles below owner may add people.
  if (!mayGrantRole("owner", input.role)) {
    return { ok: false, status: 403, message: ROLE_ABOVE_OWN_MESSAGE }
  }
  return { ok: true }
}

/** May `actorId` change `targetId`'s role and/or switch them off or on? */
export const teamChangeVerdict = (input: {
  team: PartnerTeamRow[]
  actorId: string | null | undefined
  targetId: string
  change: { role?: PartnerRole; is_active?: boolean }
}): TeamVerdict => {
  const { team, actorId, targetId, change } = input
  if (!actsAsOwner(team, actorId)) {
    return { ok: false, status: 403, message: OWNER_ONLY_MESSAGE }
  }
  const target = team.find((r) => r.id === targetId)
  if (!target) {
    return { ok: false, status: 404, message: TEAM_MEMBER_NOT_FOUND_MESSAGE }
  }
  if (change.role !== undefined && !mayGrantRole("owner", change.role)) {
    return { ok: false, status: 403, message: ROLE_ABOVE_OWN_MESSAGE }
  }
  if (targetId === actorId && change.is_active === false) {
    return { ok: false, status: 400, message: SELF_SWITCH_OFF_MESSAGE }
  }
  const after = team.map((r) =>
    r.id === targetId
      ? {
          ...r,
          ...(change.role !== undefined ? { role: change.role } : {}),
          ...(change.is_active !== undefined ? { is_active: change.is_active } : {}),
        }
      : r
  )
  if (activeOwners(team).length > 0 && activeOwners(after).length === 0) {
    return { ok: false, status: 400, message: LAST_OWNER_MESSAGE }
  }
  return { ok: true }
}

/** "First Last", else the email, else null. */
export const teamRowName = (row: PartnerTeamRow | null | undefined): string | null => {
  if (!row) return null
  const name = [row.first_name, row.last_name].map((s) => (s ?? "").trim()).filter(Boolean).join(" ")
  return name || row.email || null
}

// ───────────────────────────── lookups ─────────────────────────────

const LOGIN_MEMORY_MS = 5 * 60 * 1000
const MAX_REMEMBERED = 5000
const rememberedLogins = new Map<string, { at: number; logins: LoginIdentity[] }>()

/** Tests, and anything that changes a login's email or phone. */
export const forgetLoginIdentities = (authIdentityId?: string) => {
  if (authIdentityId) rememberedLogins.delete(authIdentityId)
  else rememberedLogins.clear()
}

/** The email / phone a sign-in identity carries. Remembered per process for 5 minutes. */
export const loginIdentitiesFor = async (
  container: MedusaContainer | any,
  authIdentityId: string,
  nowMs: number = Date.now()
): Promise<LoginIdentity[]> => {
  const hit = rememberedLogins.get(authIdentityId)
  if (hit && nowMs - hit.at < LOGIN_MEMORY_MS) return hit.logins
  const authModule: any = container.resolve(Modules.AUTH)
  const rows: any[] = await authModule.listProviderIdentities(
    { auth_identity_id: authIdentityId },
    { select: ["id", "provider", "entity_id"] }
  )
  const logins = (rows ?? []).map((p) => ({ provider: p?.provider, entity_id: p?.entity_id }))
  // An identity with no sign-in method yet is not worth remembering.
  if (logins.length) {
    if (rememberedLogins.size >= MAX_REMEMBERED) rememberedLogins.clear()
    rememberedLogins.set(authIdentityId, { at: nowMs, logins })
  }
  return logins
}

const TEAM_FIELDS = ["id", "email", "phone", "first_name", "last_name", "role", "is_active", "created_at"]

/** A partner's team rows, oldest first. One indexed read. */
export const listPartnerTeam = async (
  container: MedusaContainer | any,
  partnerId: string
): Promise<PartnerTeamRow[]> => {
  const partnerService: any = container.resolve("partner")
  const rows: PartnerTeamRow[] = await partnerService.listPartnerAdmins(
    { partner_id: partnerId },
    { select: TEAM_FIELDS, take: 500, order: { created_at: "ASC" } }
  )
  return (rows ?? []).filter(Boolean)
}

/** The person behind a partner sign-in. Throws only if the database cannot be read. */
export const resolvePartnerActor = async (
  container: MedusaContainer | any,
  who: { partnerId: string; authIdentityId?: string | null }
): Promise<PartnerActor> => {
  const [team, logins] = await Promise.all([
    listPartnerTeam(container, who.partnerId),
    who.authIdentityId ? loginIdentitiesFor(container, who.authIdentityId) : Promise.resolve([]),
  ])
  const admin = matchTeamRow(team, logins)
  return {
    partner_id: who.partnerId,
    auth_identity_id: who.authIdentityId ?? null,
    admin,
    acts_as_owner: actsAsOwner(team, admin?.id),
    team,
  }
}

/** True when the login behind these claims is a team member who is switched off. */
export const isSwitchedOff = (actor: PartnerActor | null | undefined): boolean =>
  !!actor?.admin && actor.admin.is_active === false

// ───────────────────────────── per request ─────────────────────────────

const ACTOR_KEY = Symbol.for("jyt.partner_actor")

type ClaimsLike = { actor_type?: string | null; actor_id?: string | null; auth_identity_id?: string | null }

/**
 * The person behind THIS request, looked up once and kept on the request.
 * `claims` is for the guards that run before `authenticate` (they verify the
 * token themselves); routes leave it out and `req.auth_context` is used.
 * Null when the request is not a partner's.
 */
export const partnerActorForRequest = (req: any, claims?: ClaimsLike | null): Promise<PartnerActor | null> => {
  const ctx: ClaimsLike | undefined = claims ?? req?.auth_context
  if (!ctx || ctx.actor_type !== "partner" || !ctx.actor_id) return Promise.resolve(null)
  const kept = req[ACTOR_KEY] as { key: string; actor: Promise<PartnerActor> } | undefined
  const key = `${ctx.actor_id}:${ctx.auth_identity_id ?? ""}`
  if (kept && kept.key === key) return kept.actor
  const actor = resolvePartnerActor(req.scope, {
    partnerId: ctx.actor_id,
    authIdentityId: ctx.auth_identity_id,
  })
  req[ACTOR_KEY] = { key, actor }
  // A failed lookup must not be kept for the rest of the request.
  actor.catch(() => {
    if (req[ACTOR_KEY]?.actor === actor) delete req[ACTOR_KEY]
  })
  return actor
}

export type ActedBy = {
  partner_id: string
  /** The team member who acted. Null when the login matches no team row. */
  admin_id: string | null
  name: string | null
  /**
   * What to write in a record's "by" field: the person when known, else the
   * partner (what every route wrote before).
   */
  by: string
}

/** Who did this, for the record being written. */
export const actedBy = async (req: any): Promise<ActedBy | null> => {
  const actor = await partnerActorForRequest(req).catch(() => null)
  if (!actor) {
    const partnerId = req?.auth_context?.actor_type === "partner" ? req.auth_context.actor_id : null
    return partnerId ? { partner_id: partnerId, admin_id: null, name: null, by: partnerId } : null
  }
  return {
    partner_id: actor.partner_id,
    admin_id: actor.admin?.id ?? null,
    name: teamRowName(actor.admin),
    by: actor.admin?.id ?? actor.partner_id,
  }
}

/**
 * The id to write in a record's existing "by" field: the team member when the
 * sign-in matches one, else the partner (what these fields held before).
 *
 * 🔴 Only for fields nothing compares to the partner's id. A payment capture's
 * `created_by`, for one, decides who collected the money and must stay the
 * partner id.
 */
export const personOrPartner = async (req: any): Promise<string> =>
  ((await actedBy(req))?.by ?? req?.auth_context?.actor_id ?? null) as string
