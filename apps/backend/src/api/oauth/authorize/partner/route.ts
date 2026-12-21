/**
 * GET /oauth/authorize/partner — who would this connection act for? (#2937)
 *
 * Called by the consent page right after a partner signs in, with the bearer
 * that sign-in returned (registered behind `authenticate("partner",
 * ["bearer"])` in `src/api/middlewares.ts`). Answers the partner accounts this
 * login may connect an app to, so the page can ask "Allow <app> to access
 * <partner>?" by name — and offer a choice when there is more than one.
 *
 * Read-only. The list is a convenience for the page: the consent endpoint
 * works the same list out again and refuses anything not on it.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  listPartnersForLogin,
  secondFactorStillOwed,
} from "../../../../lib/mcp-oauth-partner"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const auth = (req as any).auth_context
  res.setHeader("cache-control", "no-store")

  if (!auth?.actor_id || auth?.actor_type !== "partner" || auth?.mcp_oauth) {
    return res.status(401).json({
      error: "access_denied",
      error_description: "Sign in as a partner first.",
    })
  }
  if (await secondFactorStillOwed(req.scope, auth)) {
    return res.status(403).json({
      error: "access_denied",
      error_description: "Finish two-step sign-in first.",
    })
  }

  const partners = await listPartnersForLogin(req.scope, auth)
  return res.json({
    partners: partners.map((p) => ({
      id: p.id,
      name: p.name,
      handle: p.handle,
      admin_email: p.admin_email,
    })),
  })
}
