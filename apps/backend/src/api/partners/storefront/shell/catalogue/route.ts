import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { describeCatalogue } from "../../../../../lib/storefront-shell"
import { getPartnerWebsite } from "../../helpers"

/**
 * GET /partners/storefront/shell/catalogue
 *
 * Everything a store can be built from: the block types with their settings,
 * the brand settings, and the operations with their arguments. The same for
 * every store; the partner check only keeps the route to partners with one.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  await getPartnerWebsite(req.auth_context, req.scope)
  res.json({ catalogue: describeCatalogue() })
}
