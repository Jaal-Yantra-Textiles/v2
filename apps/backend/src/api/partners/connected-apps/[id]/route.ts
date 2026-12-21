/**
 * DELETE /partners/connected-apps/:id — disconnect an app (#2937).
 *
 * @scope partner (any admin of the partner the connection belongs to)
 *
 * Takes effect on the app's very next request: `/mcp/partner` and every
 * `/partners/*` route look the authorization up each time, and the refresh
 * token is dropped at the same moment.
 *
 * Another partner's connection answers 404, never 403 — do not confirm it
 * exists. Disconnecting twice is fine.
 */
import type {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { MCP_OAUTH_MODULE } from "../../../../modules/mcp_oauth"
import type McpOauthService from "../../../../modules/mcp_oauth/service"

export const DELETE = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) {
    return res.status(401).json({ message: "Partner authentication required" })
  }
  const id = String((req.params as any).id || "")
  const service = req.scope.resolve(MCP_OAUTH_MODULE) as McpOauthService
  const row = await service.getToken(id)
  if (!row || row.resource !== "partner" || row.partner_id !== partnerId) {
    return res.status(404).json({ message: `No connected app ${id}.` })
  }
  await service.revokeToken(id)
  res.json({ id, revoked: true })
}
