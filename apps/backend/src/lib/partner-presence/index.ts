import jwt from "jsonwebtoken"

/**
 * When did a partner last sign in, and when were they last in the app?
 *
 * Staff ask this before sending a partner something: "will they see it?".
 * `partner_admin.last_login` existed for years with nothing writing it, so
 * every partner read as "never logged in". These are the rules; the database
 * work is in `./record`.
 *
 *  - `last_login`         set when that login actually signs in.
 *  - `last_active_at`     set when that login uses the partner API, at most
 *                         once per `ACTIVITY_WINDOW_MS`.
 *  - `last_active_client` which app that last use came from.
 *
 * 🔴 `null` means "not seen since tracking began", NOT "never". A partner who
 * signed in last month and has not opened the app since the deploy reads null.
 */

/**
 * The day this shipped. Say it next to every null, so nobody reads "never".
 * Change it if the deploy lands on another day.
 */
export const PARTNER_SEEN_TRACKING_SINCE = "2026-12-23"

/** A login's activity is rewritten at most once in this long. */
export const ACTIVITY_WINDOW_MS = 10 * 60 * 1000

export const PARTNER_CLIENT_KINDS = ["web", "android", "ios"] as const
export type PartnerClientKind = (typeof PARTNER_CLIENT_KINDS)[number]

type DateLike = Date | string | number | null | undefined

/** Milliseconds, or null when there is no usable date. `0` is a date, not null. */
const toMs = (value: DateLike): number | null => {
  if (value === null || value === undefined || value === "") return null
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime()
  return Number.isNaN(ms) ? null : ms
}

/**
 * Should this use of the API be written down?
 *
 * Yes when nothing is stored, or what is stored is a full window old. A stored
 * time in the future (two servers, clocks apart) counts as fresh: writing
 * again would not make it more true.
 */
export const shouldRecordActivity = (
  stored: DateLike,
  now: Date,
  windowMs: number = ACTIVITY_WINDOW_MS
): boolean => {
  const storedMs = toMs(stored)
  if (storedMs === null) return true
  return now.getTime() - storedMs >= windowMs
}

/**
 * Which app sent this request.
 *
 * The phone apps send no header of their own, so this reads the HTTP library's
 * default User-Agent, the same signal `isPhoneAppRequest` (two-step sign-in)
 * already depends on: OkHttp / Dalvik on Android, CFNetwork on iOS. A browser
 * says "Mozilla/". Anything else (a script, a connector) is not named: null.
 */
export const clientKindFromHeaders = (
  headers: Record<string, unknown> | undefined
): PartnerClientKind | null => {
  const ua = String((headers ?? {})["user-agent"] ?? "")
  if (/\bokhttp\//i.test(ua) || /\bDalvik\//i.test(ua)) return "android"
  if (/\bCFNetwork\//i.test(ua)) return "ios"
  if (/^Mozilla\//.test(ua)) return "web"
  return null
}

type ProviderIdentity = { provider?: string | null; entity_id?: string | null }
type AdminIdentityRow = { id: string; email?: string | null; phone?: string | null }

/**
 * Which of a partner's logins a sign-in belongs to.
 *
 * Every login of a partner carries the SAME `actor_id` (the partner's id), so
 * the person is found through the sign-in's identity: its email, else its
 * phone number. Same order as `/partners/auth/refresh`.
 */
export const matchAdminForIdentity = <T extends AdminIdentityRow>(
  admins: T[] | null | undefined,
  providerIdentities: ProviderIdentity[] | null | undefined
): T | null => {
  const rows = (admins ?? []).filter(Boolean)
  const identities = (providerIdentities ?? []).filter(Boolean)
  const email = identities.find((p) => p.provider === "emailpass")?.entity_id?.toLowerCase?.()
  if (email) {
    const byEmail = rows.find((a) => a.email?.toLowerCase?.() === email)
    if (byEmail) return byEmail
  }
  for (const identity of identities) {
    if (identity.provider === "emailpass" || !identity.entity_id) continue
    const byPhone = rows.find((a) => !!a.phone && a.phone === identity.entity_id)
    if (byPhone) return byPhone
  }
  return null
}

export type PresenceAdminRow = {
  last_login?: DateLike
  last_active_at?: DateLike
  last_active_client?: string | null
}

export type PartnerPresence = {
  /** Newest sign-in or use of the app by any login of the partner. */
  last_seen_at: string | null
  /** The app that newest moment came from, when known. */
  last_seen_client: PartnerClientKind | null
  /** Any login signed in or used the app since tracking began. */
  ever_signed_in: boolean
  /** The day tracking began: what a null is measured from. */
  seen_tracking_since: string
}

/** One partner's answer, from its logins. */
export const summarizePartnerPresence = (
  admins: PresenceAdminRow[] | null | undefined
): PartnerPresence => {
  let newest: number | null = null
  let client: PartnerClientKind | null = null
  for (const admin of admins ?? []) {
    if (!admin) continue
    const activeMs = toMs(admin.last_active_at)
    const loginMs = toMs(admin.last_login)
    for (const [ms, isActivity] of [
      [activeMs, true],
      [loginMs, false],
    ] as [number | null, boolean][]) {
      if (ms === null) continue
      if (newest === null || ms > newest || (ms === newest && isActivity)) {
        newest = ms
        // A sign-in does not say which app; only a use of the API does.
        client =
          isActivity && (PARTNER_CLIENT_KINDS as readonly string[]).includes(admin.last_active_client ?? "")
            ? (admin.last_active_client as PartnerClientKind)
            : null
      }
    }
  }
  return {
    last_seen_at: newest === null ? null : new Date(newest).toISOString(),
    last_seen_client: client,
    ever_signed_in: newest !== null,
    seen_tracking_since: PARTNER_SEEN_TRACKING_SINCE,
  }
}

export type PartnerSignIn = { partnerId: string; authIdentityId: string }

/**
 * Did this response just sign a partner in?
 *
 * Every door that signs a partner in answers with `{ token }`: the password
 * and phone-PIN routes, the two-step code, the WhatsApp link, the designer
 * invite. So the answer itself is read, in one place, instead of editing each
 * door. A sign-in is a token that names a partner AND opens the API:
 *
 *  - `mfa_required` / `verification_required` answers carry a token that opens
 *    nothing: not a sign-in yet;
 *  - a token that says two-step is on without a finished code: same;
 *  - a token with no `actor_id` (someone who registered and has no partner
 *    yet): nobody to record.
 *
 * The token was minted by this server a moment ago, so it is decoded, not
 * verified.
 */
export const partnerSignInFromResponse = (body: unknown): PartnerSignIn | null => {
  if (!body || typeof body !== "object") return null
  const b = body as Record<string, unknown>
  if (b.mfa_required === true || b.verification_required === true) return null
  if (typeof b.token !== "string" || !b.token) return null
  let claims: any = null
  try {
    claims = jwt.decode(b.token)
  } catch {
    return null
  }
  if (!claims || typeof claims !== "object") return null
  if (claims.actor_type !== "partner") return null
  if (claims.mcp_oauth) return null
  if (claims.mfa_enabled === true && !claims.mfa_challenge_completed_at) return null
  if (typeof claims.actor_id !== "string" || !claims.actor_id) return null
  if (typeof claims.auth_identity_id !== "string" || !claims.auth_identity_id) return null
  return { partnerId: claims.actor_id, authIdentityId: claims.auth_identity_id }
}
