import { Modules } from "@medusajs/framework/utils"

/**
 * Two-step sign-in (authenticator-app codes) for PARTNERS.
 *
 * Medusa's auth module does the real work: it stores the authenticator secret,
 * answers a password with `mfa_required` + a challenge, and stamps
 * `mfa_enabled` / `mfa_challenge_completed_at` on the token it issues. The
 * framework's `authenticate` then refuses a token that SAYS `mfa_enabled`
 * without a completed challenge.
 *
 * That only covers tokens Medusa itself minted. This codebase has other doors
 * that hand a partner a session (the WhatsApp link, the designer invite, the
 * 30-day refresh) and a session from BEFORE two-step was turned on says nothing
 * about it either. So the rules here ask the DATABASE, not the token:
 *
 *   a partner session whose sign-in has two-step on, and whose token does not
 *   record a finished second step, is refused.
 *
 * 🔴 Everything here fails CLOSED: if the factors cannot be read, the second
 * step counts as owed. A guard that cannot read the rule must not waive it.
 */

/** What every refusal says. Short, and tells the person what to do next. */
export const TWO_STEP_REQUIRED_MESSAGE =
  "Two-step sign-in is on for this account. Sign in again with your password and your code."

/** Machine-readable twin of the message, so a client need not match on text. */
export const TWO_STEP_REQUIRED_CODE = "two_step_required"

/** What the phone apps are told: they cannot ask for a code yet. */
export const TWO_STEP_APP_MESSAGE =
  "Two-step sign-in is on for this account, and the phone app cannot ask for the code yet. Sign in on the website instead, or turn two-step sign-in off there (Settings, then Security) to use the app."

/**
 * Is the feature usable on this server at all?
 *
 * Medusa encrypts authenticator secrets with `AUTH_MFA_ENCRYPTION_KEY`
 * (`defineConfig` reads exactly this variable into the auth module). Without it
 * `POST /auth/mfa/factors` throws, so the settings screen asks here first and
 * says "not available yet" instead of showing an error.
 */
export const twoStepAvailable = (env: NodeJS.ProcessEnv = process.env): boolean =>
  typeof env.AUTH_MFA_ENCRYPTION_KEY === "string" && env.AUTH_MFA_ENCRYPTION_KEY.trim().length > 0

export type TwoStepClaims = {
  actor_type?: string
  auth_identity_id?: string
  mfa_challenge_completed_at?: string | null
  mcp_oauth?: unknown
}

/**
 * Should the database be asked about this session at all?
 *
 * Pure, so the rule can be unit-tested without a container:
 *  - not a partner session: not ours to judge;
 *  - an OAuth-issued token (ChatGPT / Claude connector): the authorize page
 *    already demanded the second step before any code was issued, and those
 *    tokens are held to their grant by `enforcePartnerOauthToken`;
 *  - a token that records a finished second step: nothing owed;
 *  - no auth identity: `authenticate` will refuse it anyway.
 */
export const needsTwoStepLookup = (claims: TwoStepClaims | null | undefined): boolean => {
  if (!claims || claims.actor_type !== "partner") return false
  if (claims.mcp_oauth) return false
  if (claims.mfa_challenge_completed_at) return false
  return typeof claims.auth_identity_id === "string" && claims.auth_identity_id.length > 0
}

/** True when this auth identity has an authenticator app turned on. Fails closed. */
export const identityHasTwoStep = async (
  container: any,
  authIdentityId: string | string[]
): Promise<boolean> => {
  const ids = (Array.isArray(authIdentityId) ? authIdentityId : [authIdentityId]).filter(Boolean)
  if (!ids.length) return false
  try {
    const authModule: any = container.resolve(Modules.AUTH)
    const enabled = await authModule.listAuthMfa(
      { auth_identity_id: ids, status: "enabled" },
      { select: ["id"] }
    )
    return (enabled ?? []).length > 0
  } catch {
    return true
  }
}

/**
 * True when ANY login of this partner has two-step on.
 *
 * Used by the doors that sign a partner in without naming a person (the
 * WhatsApp link picks "an" identity of the partner). If one person of the
 * partner asked for a second step, a link that needs no password at all must
 * not open the same account. Fails closed.
 */
export const partnerHasTwoStep = async (container: any, partnerId: string): Promise<boolean> => {
  if (!partnerId) return false
  try {
    const authModule: any = container.resolve(Modules.AUTH)
    const identities = await authModule.listAuthIdentities(
      { app_metadata: { partner_id: partnerId } },
      { select: ["id"] }
    )
    return await identityHasTwoStep(
      container,
      (identities ?? []).map((i: any) => i.id)
    )
  } catch {
    return true
  }
}

/** The whole question for one session: does it still owe the second step? */
export const partnerSessionOwesTwoStep = async (
  container: any,
  claims: TwoStepClaims | null | undefined
): Promise<boolean> => {
  if (!needsTwoStepLookup(claims)) return false
  return identityHasTwoStep(container, claims!.auth_identity_id as string)
}

/**
 * Is this request from one of our phone apps?
 *
 * The apps send no header of their own, so this reads the HTTP library's
 * default User-Agent: OkHttp on Android, CFNetwork/Darwin on iOS. A future app
 * build that CAN ask for the code opts out by sending `x-jyt-two-step: 1`.
 */
export const isPhoneAppRequest = (headers: Record<string, unknown> | undefined): boolean => {
  const h = headers ?? {}
  const optIn = String((h as any)["x-jyt-two-step"] ?? "").trim()
  if (optIn === "1" || optIn.toLowerCase() === "true") return false
  const ua = String((h as any)["user-agent"] ?? "")
  return /\bokhttp\//i.test(ua) || /\bCFNetwork\//i.test(ua) || /\bDalvik\//i.test(ua)
}
