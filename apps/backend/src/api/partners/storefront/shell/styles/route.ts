import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { describeStorefrontStyles } from "../../../../../lib/storefront-shell"
import { getPartnerWebsite } from "../../helpers"

/**
 * GET /partners/storefront/shell/styles
 *
 * Every style a store can set with the set_style operation: store-wide tokens
 * and per-component overrides, with their allowed values. The same for every
 * store; the partner check only keeps the route to partners with one.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  await getPartnerWebsite(req.auth_context, req.scope)
  res.json({ styles: describeStorefrontStyles() })
}
