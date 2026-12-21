/**
 * POST /oauth/authorize/partner-consent — turn a partner's "Allow" into an
 * authorization code for the Partner MCP (#2937).
 *
 * The partner twin of `../consent/route.ts`, and separate from it on purpose:
 * that endpoint runs behind an ADMIN sign-in and only ever issues admin codes;
 * this one runs behind a PARTNER sign-in (`authenticate("partner",
 * ["bearer"])`, bearer only — no cookie, so nothing ambient to ride on) and
 * only ever issues partner codes. Neither can be talked into the other's.
 *
 * What the code is bound to, and can never be changed afterwards:
 *
 *   - the client and the exact redirect URI;
 *   - the PKCE challenge (S256 only);
 *   - `resource: "partner"`;
 *   - ONE partner — chosen from the partners this login may act for, worked
 *     out here from the database and not from anything the page sent.
 *
 * 🔴 `partner_id` in the body is a request. It is honoured only if it is on
 * the list `listPartnersForLogin` returns for the signed-in login; anything
 * else is refused. Without that check a partner could ask for a token on
 * someone else's partner.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  MCP_OAUTH_CODE_TTL_SEC,
  randomSecret,
  redirectUriRegistered,
  resourceKindFromIndicator,
  sha256,
} from "../../../../lib/mcp-oauth"
import {
  listPartnersForLogin,
  secondFactorStillOwed,
} from "../../../../lib/mcp-oauth-partner"
import { MCP_OAUTH_MODULE } from "../../../../modules/mcp_oauth"
import type McpOauthService from "../../../../modules/mcp_oauth/service"

const fail = (
  res: MedusaResponse,
  status: number,
  error: string,
  description: string
) => {
  res.setHeader("cache-control", "no-store")
  res.status(status).json({ error, error_description: description })
}

export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const auth = (req as any).auth_context
  if (!auth?.actor_id || auth?.actor_type !== "partner") {
    return fail(res, 401, "access_denied", "Sign in as a partner before allowing.")
  }
  // A token minted by this very flow must not be able to mint another: the
  // consent step is where a HUMAN is the point. Without this a connected app
  // could quietly give itself a second, longer-lived connection.
  if (auth?.mcp_oauth) {
    return fail(
      res,
      403,
      "access_denied",
      "A connected app cannot allow another app. Sign in with your password."
    )
  }
  // Two-step sign-in. No code on a password alone.
  if (await secondFactorStillOwed(req.scope, auth)) {
    return fail(res, 403, "access_denied", "Finish two-step sign-in before allowing.")
  }

  const body = (req.body ?? {}) as Record<string, any>
  if (resourceKindFromIndicator(body.resource) === "admin") {
    return fail(
      res,
      400,
      "invalid_target",
      "That resource is the Admin MCP. A partner sign-in cannot authorize it."
    )
  }

  const clientId = String(body.client_id || "")
  const redirectUri = String(body.redirect_uri || "")
  const codeChallenge = String(body.code_challenge || "")
  const codeChallengeMethod = String(
    body.code_challenge_method || "S256"
  ).toUpperCase()

  if (!clientId || !redirectUri || !codeChallenge) {
    return fail(
      res,
      400,
      "invalid_request",
      "client_id, redirect_uri and code_challenge are all required."
    )
  }
  if (codeChallengeMethod !== "S256") {
    return fail(res, 400, "invalid_request", "code_challenge_method must be S256.")
  }

  const service = req.scope.resolve(MCP_OAUTH_MODULE) as McpOauthService
  const client = await service.getClient(clientId)
  if (!client) {
    return fail(res, 400, "invalid_client", "Unknown client_id.")
  }
  if (!redirectUriRegistered(client.redirect_uris, redirectUri)) {
    return fail(
      res,
      400,
      "invalid_request",
      "redirect_uri does not match a registered value."
    )
  }

  const allowed = await listPartnersForLogin(req.scope, auth)
  if (!allowed.length) {
    return fail(
      res,
      403,
      "access_denied",
      "This sign-in is not an active admin of an active partner account."
    )
  }
  const asked = typeof body.partner_id === "string" ? body.partner_id : ""
  const chosen = asked
    ? allowed.find((p) => p.id === asked)
    : allowed.length === 1
      ? allowed[0]
      : undefined
  if (!chosen) {
    return fail(
      res,
      asked ? 403 : 400,
      asked ? "access_denied" : "invalid_request",
      asked
        ? "You cannot connect an app to that partner account."
        : "Choose which partner account to connect."
    )
  }

  const code = randomSecret(32)
  await service.createMcpOauthGrants({
    code_hash: sha256(code),
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    // The partner admin who approved. `partner_id` is who the token acts as.
    user_id: chosen.admin_id,
    auth_identity_id: auth?.auth_identity_id || null,
    level: "partner",
    resource: "partner",
    partner_id: chosen.id,
    state: typeof body.state === "string" && body.state ? body.state : null,
    expires_at: new Date(Date.now() + MCP_OAUTH_CODE_TTL_SEC * 1000),
    metadata: { approved_by_email: chosen.admin_email },
  })

  const url = new URL(redirectUri)
  url.searchParams.set("code", code)
  if (body.state) url.searchParams.set("state", String(body.state))

  // JSON rather than a 302: the caller is a fetch() inside the consent page,
  // and a redirect there would be followed by fetch instead of navigating the
  // top-level document to the client.
  res.setHeader("cache-control", "no-store")
  return res.json({
    redirect_to: url.toString(),
    partner: { id: chosen.id, name: chosen.name },
  })
}
