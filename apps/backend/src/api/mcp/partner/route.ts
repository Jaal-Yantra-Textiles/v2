/**
 * POST /mcp/partner — the Partner MCP endpoint for OAuth clients (#2937).
 *
 * ## Why this exists next to `/partners/mcp`
 *
 * ChatGPT and Claude connectors cannot be handed a bearer to paste. They find
 * out where to sign in from a `WWW-Authenticate: Bearer resource_metadata=…`
 * header on a 401, and a `/partners/*` route cannot send one: its
 * `authenticate("partner")` middleware answers `{"message":"Unauthorized"}`
 * first. So this mount lives outside `/partners/*`, checks the bearer itself,
 * and hands a good request to the SAME handler `/partners/mcp` uses — same
 * tools, same dry-run and confirm rails, same write flag.
 *
 * `/partners/mcp` is unchanged; the in-app assistant keeps using it.
 *
 * ## What it accepts
 *
 * Only an access token this server's OAuth flow issued FOR THIS RESOURCE:
 * a partner-actor JWT carrying `mcp_oauth`, whose authorization row is live,
 * is a partner authorization, and names the token's own partner. So:
 *
 *   - an ADMIN OAuth token is refused (wrong actor);
 *   - a pasted partner sign-in token is refused (no `mcp_oauth` claim) — that
 *     is what `/partners/mcp` is for, and refusing it here keeps this door to
 *     tokens a partner can see and disconnect;
 *   - a disconnected or expired token is refused, with the challenge, so the
 *     client can send the partner to sign in again.
 *
 * Which partner's data a tool can reach is not decided here. The dispatcher
 * calls the real `/partners/*` routes with this same bearer, and each of them
 * scopes to the token's partner exactly as it does for a signed-in partner.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getAuthContextFromJwtToken } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { isMcpDirectoryMode } from "../../../lib/mcp-core"
import {
  partnerBearerChallenge,
  resolveOauthIssuer,
} from "../../../lib/mcp-oauth"
import { verifyPartnerOauthClaims } from "../../../lib/mcp-oauth-partner"
import {
  isSwitchedOff,
  LOGIN_SWITCHED_OFF_MESSAGE,
  partnerActorForRequest,
} from "../../../lib/partner-actor"
import { MCP_OAUTH_MODULE } from "../../../modules/mcp_oauth"
import type McpOauthService from "../../../modules/mcp_oauth/service"
import {
  handlePartnerMcpRequest,
  partnerMcpMethodNotAllowed,
} from "../../partners/mcp/lib/handler"

const unauthorized = (
  req: MedusaRequest,
  res: MedusaResponse,
  code: string,
  description: string
) => {
  res.setHeader(
    "www-authenticate",
    partnerBearerChallenge(resolveOauthIssuer(req), { code, description })
  )
  res.status(401).json({ error: code, error_description: description })
}

/**
 * Authenticate the request, or answer 401 with the discovery challenge.
 * Returns true when the request may proceed.
 */
const authenticateOrChallenge = async (
  req: MedusaRequest,
  res: MedusaResponse
): Promise<boolean> => {
  if (!req.get("authorization")) {
    unauthorized(
      req,
      res,
      "invalid_token",
      "Authorization required. Authorize at this server's OAuth endpoints."
    )
    return false
  }

  const { projectConfig } = req.scope.resolve(
    ContainerRegistrationKeys.CONFIG_MODULE
  ) as any
  const http = projectConfig?.http ?? {}

  // The framework's own verification, so a token accepted here is accepted
  // identically by the `/partners/*` routes the dispatcher then calls. Partner
  // actors ONLY: an admin token verifies fine and is still not for this door.
  const authContext = getAuthContextFromJwtToken(
    req.get("authorization"),
    http.jwtSecret,
    ["bearer"],
    ["partner"],
    http.jwtPublicKey,
    http.jwtVerifyOptions ?? http.jwtOptions
  ) as any

  if (!authContext?.actor_id) {
    unauthorized(
      req,
      res,
      "invalid_token",
      "The access token is missing, malformed, expired, or not a partner token."
    )
    return false
  }

  const verdict = await verifyPartnerOauthClaims(req.scope, authContext)
  if (!verdict.ok) {
    if (verdict.status === 503) {
      res.status(503).json({
        error: "temporarily_unavailable",
        error_description: verdict.message,
      })
      return false
    }
    unauthorized(req, res, "invalid_token", verdict.message)
    return false
  }

  // The person who connected the app has since been switched off: the
  // connection stops with them, at once (the tools' own /partners calls are
  // refused by the same rule).
  let actor
  try {
    actor = await partnerActorForRequest(req, authContext)
  } catch {
    res.status(503).json({
      error: "temporarily_unavailable",
      error_description: "Could not check that this sign-in is still allowed; refusing the request.",
    })
    return false
  }
  if (isSwitchedOff(actor)) {
    unauthorized(req, res, "invalid_token", LOGIN_SWITCHED_OFF_MESSAGE)
    return false
  }

  // Best-effort usage stamp; never block the request on it.
  void (req.scope.resolve(MCP_OAUTH_MODULE) as McpOauthService)
    .updateMcpOauthTokens([{ id: verdict.tokenId, last_used_at: new Date() }])
    .catch(() => {})

  ;(req as any).auth_context = authContext
  return true
}

export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  if (!(await authenticateOrChallenge(req, res))) return
  await handlePartnerMcpRequest(req, res, { directory: isMcpDirectoryMode() })
}

/**
 * 405 for GET/DELETE once authenticated (stateless Streamable HTTP, no SSE).
 * An unauthenticated GET still gets the 401 challenge: some clients probe with
 * GET first, and that probe is how they find the sign-in page.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  if (!(await authenticateOrChallenge(req, res))) return
  partnerMcpMethodNotAllowed(req, res)
}

export const DELETE = GET
