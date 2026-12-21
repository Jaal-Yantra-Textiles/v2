/**
 * GET /partners/connected-apps — the apps connected to this partner (#2937).
 *
 * @scope partner (any admin of the partner; the whole partner's connections)
 *
 * One row per app a partner admin allowed on the OAuth consent screen
 * (ChatGPT, Claude, …). Partner-wide on purpose: an owner can see, and cut
 * off, a connection a colleague made.
 *
 * An OAuth-issued token cannot call this — `enforcePartnerOauthToken` in
 * `src/api/middlewares.ts` refuses it before the route runs — so a connected
 * app cannot list or disconnect the others.
 */
import type {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { MCP_OAUTH_MODULE } from "../../../modules/mcp_oauth"
import type McpOauthService from "../../../modules/mcp_oauth/service"

export const serializeConnectedApp = (t: any) => ({
  id: t.id,
  client_name: (t.metadata as any)?.client_name ?? null,
  connected_by: (t.metadata as any)?.approved_by_email ?? null,
  revoked_at: t.revoked_at ?? null,
  last_used_at: t.last_used_at ?? null,
  access_expires_at: t.access_expires_at ?? null,
  refresh_expires_at: t.refresh_expires_at ?? null,
  created_at: t.created_at,
})

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) {
    return res.status(401).json({ message: "Partner authentication required" })
  }
  const service = req.scope.resolve(MCP_OAUTH_MODULE) as McpOauthService
  const rows = await service.listTokensForPartner(partnerId)
  res.json({ connected_apps: rows.map(serializeConnectedApp) })
}
