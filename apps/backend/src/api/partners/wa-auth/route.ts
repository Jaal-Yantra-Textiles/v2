import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import type { ConfigModule } from "@medusajs/framework/types"
import jwt from "jsonwebtoken"
import {
  partnerDeeplinkPath,
  verifyPartnerDeeplink,
} from "../../../modules/social-provider/whatsapp-deeplink"
import { partnerHasTwoStep, TWO_STEP_REQUIRED_CODE } from "../../../lib/auth/partner-two-step"
import {
  listPartnerTeam,
  LOGIN_SWITCHED_OFF_CODE,
  LOGIN_SWITCHED_OFF_MESSAGE,
  matchTeamRow,
} from "../../../lib/partner-actor"
import { PARTNER_MODULE } from "../../../modules/partner"

/**
 * GET /partners/wa-auth?wa_token=<jwt>
 *
 * Validates a WhatsApp deep-link token and issues a Medusa partner
 * session token. Partners click links in WhatsApp messages and land
 * here — if the deep-link is valid, we return a Medusa-shaped bearer
 * token that the partner-ui SDK can store under
 * `partner_ui_auth_token` (its configured `jwtTokenStorageKey`).
 *
 * The deep-link JWT is signed with our own JYT secret (issuer
 * "jyt-whatsapp"). The bearer we issue is signed with Medusa's
 * configured `http.jwtSecret` and matches the shape produced by
 * Medusa's `generateJwtTokenForAuthIdentity` helper, so the framework's
 * authenticate middleware accepts it on subsequent /partners/* calls.
 *
 * Synthetic run-ids of the form "<run_id>:reminder:YYYY-MM-DD" are
 * stripped from the redirect path — those are dedup keys used by the
 * reminder dispatcher, not addressable resource ids.
 */

function stripDedupSuffix(id: string | undefined | null): string | null {
  if (!id) return null
  const colonIdx = id.indexOf(":")
  return colonIdx >= 0 ? id.slice(0, colonIdx) : id
}

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const token = req.query.wa_token as string | undefined

  if (!token) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Missing wa_token parameter"
    )
  }

  const payload = verifyPartnerDeeplink(token)

  if (!payload) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "Invalid or expired token. Please request a new link via WhatsApp."
    )
  }

  // 1. Verify the partner still exists and is active.
  const partnerService = req.scope.resolve(PARTNER_MODULE) as any
  const partner = await partnerService
    .retrievePartner(payload.partnerId)
    .catch(() => null) as any

  if (!partner || partner.status === "inactive") {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "Partner not found or inactive"
    )
  }

  // 2. Find an auth_identity for this partner. setAuthAppMetadataStep
  //    in the add-partner-admin workflow stores partner.id (the parent
  //    partner's id) under app_metadata.partner_id, so all admins of a
  //    partner share the same `actor_id` for Medusa-auth purposes. We
  //    just need one — which one doesn't matter for downstream API
  //    authorization since the actor_id is the parent partner's id.
  const authModule = req.scope.resolve(Modules.AUTH) as any
  const identities: any[] = await authModule.listAuthIdentities(
    { app_metadata: { partner_id: partner.id } },
    { relations: ["provider_identities"] }
  )

  // "Which one doesn't matter" stopped being true once a team member's login
  // can be switched off: a session minted as a switched-off login is refused
  // on every request. So the link signs in as a login of an ACTIVE team
  // member; a login that matches no team row is used only if there is none.
  // If every login of the partner is switched off, the link opens nothing.
  const team = await listPartnerTeam(req.scope, partner.id)
  const matched = (identities ?? []).map((identity) => ({
    identity,
    row: matchTeamRow(team, identity?.provider_identities),
  }))
  const authIdentity =
    matched.find((m) => m.row && m.row.is_active !== false)?.identity ??
    matched.find((m) => !m.row)?.identity
  if (!authIdentity && matched.length) {
    return res.status(401).json({ message: LOGIN_SWITCHED_OFF_MESSAGE, code: LOGIN_SWITCHED_OFF_CODE })
  }
  if (!authIdentity) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "No active auth identity found for this partner. Ask an admin to invite a user."
    )
  }

  /**
   * 2b. Two-step sign-in closes this door.
   *
   * 🔴 This link signs a partner in with no password and no code, as "an"
   * identity of the partner rather than a named person. If anyone on the
   * partner's team turned two-step sign-in on, a forwarded or stolen WhatsApp
   * message must not open the same account. No session is minted: the app
   * sends them to the login page and on to the page the link pointed at.
   * Fails closed (see `partnerHasTwoStep`).
   */
  if (await partnerHasTwoStep(req.scope, partner.id)) {
    return res.status(401).json({
      message:
        "Two-step sign-in is on for this account, so this link cannot sign you in by itself. Sign in with your password and your code.",
      code: TWO_STEP_REQUIRED_CODE,
      redirect: partnerDeeplinkPath(payload.type, stripDedupSuffix(payload.runId)),
    })
  }

  // 3. Sign a Medusa-shaped session bearer with the same secret + payload
  //    layout that Medusa's generateJwtTokenForAuthIdentity produces.
  //    Keeping the shape exact is critical — the framework's auth middleware
  //    reads actor_id / actor_type / auth_identity_id from this payload.
  const configModule = req.scope.resolve<ConfigModule>(
    ContainerRegistrationKeys.CONFIG_MODULE,
  )
  const httpConfig = configModule.projectConfig.http
  const secret = (httpConfig as any).jwtSecret
  if (!secret) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "JWT secret not configured (projectConfig.http.jwtSecret).",
    )
  }
  const expiresIn = (httpConfig as any).jwtExpiresIn ?? "24h"

  const sessionToken = jwt.sign(
    {
      actor_id: partner.id,
      actor_type: "partner",
      auth_identity_id: authIdentity.id,
      app_metadata: { partner_id: partner.id },
    },
    secret,
    { expiresIn },
  )

  /**
   * 4. Build the post-login redirect path.
   *
   * 🔴 Via the SAME function `generatePartnerDeeplink` used to build the URL.
   * This was an independent `if/else` chain, and the two had to agree or the
   * partner is authenticated and then dropped somewhere else. Adding a type to
   * one and forgetting the other yields a link that works and lands on the
   * portal home — nothing errors, and the partner never learns there was
   * something to see. That is the #1529 shape; two places that must agree will
   * drift unless they call the same function.
   *
   * The deep-link's `run_id` may carry a synthetic ":reminder:YYYY-MM-DD"
   * dedup suffix; `partnerDeeplinkPath` strips it, which is why the local
   * `stripDedupSuffix` is only still used for the echoed `run_id` below.
   */
  const cleanRunId = stripDedupSuffix(payload.runId)
  const redirectPath = partnerDeeplinkPath(payload.type, cleanRunId)

  return res.json({
    token: sessionToken,
    partner_id: partner.id,
    partner_name: partner.name,
    redirect: redirectPath,
    type: payload.type,
    run_id: cleanRunId,
  })
}
