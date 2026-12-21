/**
 * Partner MCP over OAuth (#2937) — the parts that need the container.
 *
 * `src/lib/mcp-oauth.ts` stays pure. This file answers the three questions
 * the partner flow has to ask the database:
 *
 *   1. which partners may THIS login connect an app to;
 *   2. is a partner authorization still good (asked again at every refresh);
 *   3. has the person finished their second sign-in step, if they have one.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

export type PartnerLoginChoice = {
  /** Partner id — becomes the token's `actor_id`. */
  id: string
  name: string
  handle: string | null
  /** The partner admin row this login is, inside that partner. */
  admin_id: string
  admin_email: string | null
}

type AuthContextLike = {
  actor_id?: string | null
  actor_type?: string | null
  auth_identity_id?: string | null
  mfa_challenge_completed_at?: string | null
}

const PHONE_PIN_PROVIDER = "phone-pin"

/**
 * The partners a signed-in partner login may connect an app to.
 *
 * ## Why this is one partner today
 *
 * A login is an auth identity, and an auth identity names exactly one partner
 * (`app_metadata.partner_id`, which is also the login token's `actor_id`).
 * `partner_admin.email` is unique, so one email is an admin of one partner.
 *
 * 🔴 `partner_admin.person_id` is NOT used to offer a person's other partners.
 * It is filled in by matching an email to a person record (#2886 S1), nothing
 * verifies that match, and its own comment says nothing reads it to decide
 * access. Offering "the other partners of this person" from it would let a
 * login reach a partner whose password it never proved. A person with two
 * partner logins picks the partner by signing in with that partner's login.
 *
 * This is the single seam for #2886 S2: when a login gets real memberships,
 * return them here. The consent screen already shows a picker for more than
 * one entry, and the consent endpoint already refuses any partner not in this
 * list.
 *
 * Returns [] when the login is not an ACTIVE admin of an ACTIVE partner.
 */
export const listPartnersForLogin = async (
  container: any,
  auth: AuthContextLike | undefined
): Promise<PartnerLoginChoice[]> => {
  const partnerId = auth?.actor_id
  const authIdentityId = auth?.auth_identity_id
  if (!partnerId || !authIdentityId || auth?.actor_type !== "partner") return []

  const authModule: any = container.resolve(Modules.AUTH)
  const authIdentity = await authModule
    .retrieveAuthIdentity(authIdentityId, { relations: ["provider_identities"] })
    .catch(() => null)
  // The identity must still name this partner: a token for a partner the
  // identity has since been moved off proves nothing about today.
  if (!authIdentity || authIdentity.app_metadata?.partner_id !== partnerId) {
    return []
  }

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "partners",
    fields: [
      "id",
      "name",
      "handle",
      "status",
      "admins.id",
      "admins.email",
      "admins.phone",
      "admins.is_active",
    ],
    filters: { id: partnerId },
  })
  const partner = data?.[0]
  if (!partner || partner.status === "inactive") return []

  const identities: any[] = authIdentity.provider_identities ?? []
  const email = identities
    .find((p) => p?.provider === "emailpass")
    ?.entity_id?.toLowerCase?.()
  const phone = identities.find((p) => p?.provider === PHONE_PIN_PROVIDER)
    ?.entity_id
  const admins: any[] = (partner.admins ?? []).filter(Boolean)
  const admin =
    (email && admins.find((a) => a?.email?.toLowerCase?.() === email)) ||
    (phone && admins.find((a) => a?.phone && a.phone === phone)) ||
    null
  if (!admin || admin.is_active === false) return []

  return [
    {
      id: partner.id,
      name: partner.name,
      handle: partner.handle ?? null,
      admin_id: admin.id,
      admin_email: admin.email ?? null,
    },
  ]
}

/**
 * Is a partner authorization still good? Asked at every refresh, so a
 * connection made by an admin who has since been removed or switched off, or
 * for a partner that has been deactivated, stops within the hour without
 * anyone remembering to revoke it.
 */
export const partnerAuthorizationStillValid = async (
  container: any,
  token: { partner_id?: string | null; user_id?: string | null }
): Promise<boolean> => {
  if (!token?.partner_id) return false
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "partners",
    fields: ["id", "status", "admins.id", "admins.is_active"],
    filters: { id: token.partner_id },
  })
  const partner = data?.[0]
  if (!partner || partner.status === "inactive") return false
  const admin = ((partner.admins ?? []) as any[]).find(
    (a) => a?.id === token.user_id
  )
  return !!admin && admin.is_active !== false
}

export type PartnerOauthVerdict =
  | { ok: true; tokenId: string }
  | { ok: false; status: 401 | 503; message: string }

/**
 * Is this OAuth-issued partner token live, and is it really a PARTNER
 * authorization for the partner it claims to act as?
 *
 * `claims` is an already-VERIFIED JWT payload carrying `mcp_oauth`. The
 * signature proves we minted it; this proves it is still wanted. One function
 * for both doors a partner token can come through — `/mcp/partner` and every
 * `/partners/*` route — so the two cannot drift.
 *
 * Refused when:
 *   - the row is missing or revoked (a claim pointing at nothing authorizes
 *     nothing);
 *   - the row is not a `partner` authorization (an admin authorization's id in
 *     a partner-shaped token must not pass);
 *   - the row's partner is not the token's `actor_id`.
 *
 * 🔴 Fails closed (503) when the row cannot be read.
 */
export const verifyPartnerOauthClaims = async (
  container: any,
  claims: any
): Promise<PartnerOauthVerdict> => {
  const tokenId = claims?.mcp_oauth?.token_id
  if (typeof tokenId !== "string" || !tokenId) {
    return { ok: false, status: 401, message: "Not an OAuth access token." }
  }
  let row: any
  try {
    const oauth: any = container.resolve("mcp_oauth")
    row = await oauth.getToken(tokenId)
  } catch {
    return {
      ok: false,
      status: 503,
      message:
        "Could not verify this token's status; refusing the request rather than assuming it is valid.",
    }
  }
  if (!row || row.revoked_at) {
    return {
      ok: false,
      status: 401,
      message: "This connection has been disconnected. Connect the app again.",
    }
  }
  if (
    row.resource !== "partner" ||
    claims?.actor_type !== "partner" ||
    !row.partner_id ||
    row.partner_id !== claims?.actor_id
  ) {
    return {
      ok: false,
      status: 401,
      message: "This token was not issued for the Partner MCP.",
    }
  }
  return { ok: true, tokenId }
}

/**
 * `/partners/*` paths an OAuth-issued token may NOT use, even though it is a
 * partner actor. A connected app works with the partner's business data; it
 * must not be able to mint itself other credentials or change how the people
 * behind the partner sign in.
 *
 *   /partners (POST)            creates a partner from an auth identity
 *   /partners/api-keys          long-lived keys that would outlive a disconnect
 *   /partners/admins (writes)   adds another login to the partner
 *   /partners/me/pin            the person's phone sign-in PIN
 *   /partners/me/two-step       the person's two-step sign-in (it mints a token)
 *   /partners/auth              session refresh (also refused in the route)
 *   /partners/connected-apps    the list of connections itself
 */
export const partnerOauthMayNotUse = (method: string, path: string): boolean => {
  const m = (method || "GET").toUpperCase()
  const p = (path || "").split("?")[0].replace(/\/+$/, "")
  const under = (prefix: string) => p === prefix || p.startsWith(`${prefix}/`)
  if (p === "/partners") return m !== "GET" && m !== "HEAD" && m !== "OPTIONS"
  if (under("/partners/api-keys")) return true
  if (under("/partners/me/pin")) return true
  if (under("/partners/me/two-step")) return true
  if (under("/partners/auth")) return true
  if (under("/partners/connected-apps")) return true
  if (under("/partners/admins")) {
    return m !== "GET" && m !== "HEAD" && m !== "OPTIONS"
  }
  return false
}

/**
 * True when this sign-in still owes a second step.
 *
 * The framework's `authenticate` already refuses a token that SAYS
 * `mfa_enabled` without a completed challenge. This asks the database instead
 * of the token, so it also catches a token minted before the person turned
 * two-step sign-in on, and any login path that never stamps the claim. An
 * authorization code must never be issued on a first factor alone.
 *
 * 🔴 Fails closed: if the factors cannot be read, the step counts as owed.
 */
export const secondFactorStillOwed = async (
  container: any,
  auth: AuthContextLike | undefined
): Promise<boolean> => {
  if (auth?.mfa_challenge_completed_at) return false
  const authIdentityId = auth?.auth_identity_id
  if (!authIdentityId) return false
  try {
    const authModule: any = container.resolve(Modules.AUTH)
    const enabled = await authModule.listAuthMfa(
      { auth_identity_id: authIdentityId, status: "enabled" },
      { select: ["id"] }
    )
    return (enabled ?? []).length > 0
  } catch {
    return true
  }
}
