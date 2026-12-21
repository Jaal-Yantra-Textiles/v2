/**
 * GET /.well-known/oauth-protected-resource — RFC 9728 (#1306 Track B, #2937).
 *
 * The first document an MCP client fetches after a 401. It names the resource
 * and points at the authorization server, which is this same origin.
 *
 * NOTE: Medusa's file-based router ignores directories starting with ".", so
 * the actual route is registered from this handler as a middleware entry in
 * `src/api/middlewares.ts` — the `/.well-known/ucp` precedent. Exported rather
 * than inlined there so the two cannot drift.
 *
 * This server protects two resources, told apart by the path suffix RFC 9728
 * §3.1 defines:
 *
 *   /.well-known/oauth-protected-resource/mcp/partner  → the Partner MCP
 *   /.well-known/oauth-protected-resource/mcp/admin    → the Admin MCP
 *   /.well-known/oauth-protected-resource              → the Admin MCP
 *
 * The bare form and any other suffix keep answering for the admin resource,
 * which is what they did before the partner one existed.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  MCP_OAUTH_PARTNER_RESOURCE_PATH,
  partnerProtectedResourceMetadata,
  protectedResourceMetadata,
  resolveOauthIssuer,
} from "../../../lib/mcp-oauth"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("cache-control", "public, max-age=300")
  const issuer = resolveOauthIssuer(req)
  const path = (req.originalUrl || req.url || "")
    .split("?")[0]
    .replace(/\/+$/, "")
  if (path.endsWith(MCP_OAUTH_PARTNER_RESOURCE_PATH)) {
    return res.json(partnerProtectedResourceMetadata(issuer))
  }
  res.json(protectedResourceMetadata(issuer))
}
