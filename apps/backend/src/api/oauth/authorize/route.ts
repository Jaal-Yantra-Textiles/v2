/**
 * GET /oauth/authorize — the consent screen (#1306 Track B, partners #2937).
 *
 * This is the only place a third party can acquire authority, and the whole
 * design leans on it: dynamic registration hands out nothing, and every token
 * is traceable to a human who typed their password here.
 *
 * One endpoint serves both protected resources. Which one is being asked for
 * comes from the RFC 8707 `resource` parameter (or the scope, for a client
 * that sends none) — see `resolveRequestedResourceKind`:
 *
 *   admin    an admin signs in and picks a rung on the scope ladder.
 *   partner  a partner admin signs in and allows the app onto ONE partner.
 *
 * The page is self-contained HTML with no build step and no framework (see
 * `./page.ts` for the look). It does its fetches in order:
 *
 *   1. `POST /auth/{user|partner}/emailpass` — reuse Medusa's own password
 *      check rather than reimplementing one. We never see a password
 *      server-side here. If the account has two-step sign-in, core's
 *      `POST /auth/mfa/challenges/:id/verify` runs next.
 *   2. `POST /oauth/authorize/consent` (admin) or `…/partner-consent`
 *      (partner) with that bearer — mints the code.
 *   3. redirect to the client's `redirect_uri`.
 *
 * Because step 2 needs a bearer the human just obtained, the flow carries no
 * ambient authority and therefore no CSRF surface.
 *
 * ⚠️ Every parameter below is attacker-controlled, including `client_name`
 * chosen at registration. Everything interpolated into the page is escaped,
 * and the request parameters are re-validated at the consent endpoint — this
 * page's copy of them is a convenience, not a trust boundary.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MCP_SCOPE_LEVELS, mcpScopeAllows } from "../../../lib/mcp-core/tiers"
import type { McpScopeLevel } from "../../../lib/mcp-core/tiers"
import {
  levelFromScopeString,
  redirectUriRegistered,
  resolveRequestedResourceKind,
} from "../../../lib/mcp-oauth"
import {
  adminMcpCeiling,
  adminToolCountsByLevel,
} from "../../admin/mcp/lib/handler"
import { MCP_OAUTH_MODULE } from "../../../modules/mcp_oauth"
import type McpOauthService from "../../../modules/mcp_oauth/service"
import { esc, renderAuthorizePage, renderErrorPage } from "./page"

/** What each rung actually lets the client do, in the admin's language. */
const LEVEL_BLURB: Record<McpScopeLevel, string> = {
  read: "Read only. No mutation of any kind.",
  write: "Read, plus ordinary edits — catalog, tasks, partner records.",
  sensitive:
    "Adds the confirm-gated actions, including deletes and anything that spends money at a carrier.",
  dangerous:
    "Adds platform-destructive actions. Grant this only to something you would trust with the dashboard.",
}

/**
 * A hard stop with no redirect.
 *
 * When the client id or redirect URI is wrong we must NOT bounce the browser
 * anywhere — an unvalidated redirect target is exactly what an attacker
 * registering a lookalike client is fishing for. Errors that occur AFTER the
 * redirect URI is proven registered do go back to the client, per RFC 6749.
 */
const errorPage = (
  res: MedusaResponse,
  status: number,
  title: string,
  detail: string
) => {
  res.status(status)
  res.setHeader("content-type", "text/html; charset=utf-8")
  res.send(renderErrorPage(title, detail))
}

/** A query value as one string. `?state=a&state=b` arrives as an array. */
const one = (value: unknown): string =>
  typeof value === "string" ? value : Array.isArray(value) ? String(value[0] ?? "") : ""

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const q = req.query as Record<string, unknown>

  const clientId = one(q.client_id)
  const redirectUri = one(q.redirect_uri)
  const state = one(q.state)
  const codeChallenge = one(q.code_challenge)

  if (!clientId || !redirectUri) {
    return errorPage(
      res,
      400,
      "Missing parameters",
      "Both client_id and redirect_uri are required."
    )
  }

  const service = req.scope.resolve(MCP_OAUTH_MODULE) as McpOauthService
  const client = await service.getClient(clientId)
  if (!client) {
    return errorPage(
      res,
      400,
      "Unknown client",
      "That client_id is not registered with this server. Reconnect from your MCP client so it can register again."
    )
  }
  if (!redirectUriRegistered(client.redirect_uris, redirectUri)) {
    return errorPage(
      res,
      400,
      "Redirect URI mismatch",
      "That redirect_uri was not registered by this client. It must match one of the registered values exactly."
    )
  }

  // Past this point the redirect target is proven, so protocol errors are
  // reported to the client rather than to the human.
  const bounce = (error: string, description: string) => {
    const url = new URL(redirectUri)
    url.searchParams.set("error", error)
    url.searchParams.set("error_description", description)
    if (state) url.searchParams.set("state", state)
    return res.redirect(302, url.toString())
  }

  if (one(q.response_type) !== "code") {
    return bounce(
      "unsupported_response_type",
      "Only the authorization code flow is supported."
    )
  }
  if (!codeChallenge) {
    return bounce(
      "invalid_request",
      "PKCE is required: send code_challenge with code_challenge_method=S256."
    )
  }
  if (one(q.code_challenge_method).toUpperCase() !== "S256") {
    return bounce(
      "invalid_request",
      "code_challenge_method must be S256; 'plain' is not accepted."
    )
  }

  const kind = resolveRequestedResourceKind(one(q.resource), one(q.scope))

  let levelOptionsHtml: string | undefined
  if (kind === "admin") {
    const ceiling = adminMcpCeiling()
    const requested = levelFromScopeString(one(q.scope))
    const offerable = MCP_SCOPE_LEVELS.filter((l) => mcpScopeAllows(ceiling, l))
    // Default the selection to the narrowest of {what was asked for, the
    // ceiling}, and fall back to `read` when the client asked for nothing. The
    // default a tired admin accepts should be the least powerful one that works.
    const preselected: McpScopeLevel =
      requested && mcpScopeAllows(ceiling, requested) ? requested : "read"
    const counts = adminToolCountsByLevel()

    levelOptionsHtml = offerable
      .map(
        (level) =>
          `<label class="opt${level === preselected ? " sel" : ""}">` +
          `<input type="radio" name="level" value="${esc(level)}"${
            level === preselected ? " checked" : ""
          }>` +
          `<span><strong>${esc(level)}</strong> — ${esc(counts[level])} tools` +
          `<small>${esc(LEVEL_BLURB[level])}</small></span></label>`
      )
      .join("")
  }

  res.setHeader("content-type", "text/html; charset=utf-8")
  // No framing, no referrer: the page carries a password field and, briefly, a
  // bearer token in memory.
  res.setHeader("x-frame-options", "DENY")
  res.setHeader("referrer-policy", "no-referrer")
  res.setHeader("cache-control", "no-store")
  return res.send(
    renderAuthorizePage({
      kind,
      clientName: String(client.client_name ?? ""),
      redirectUri,
      params: {
        client_id: clientId,
        redirect_uri: redirectUri,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        state,
        resource: one(q.resource),
      },
      levelOptionsHtml,
    })
  )
}
