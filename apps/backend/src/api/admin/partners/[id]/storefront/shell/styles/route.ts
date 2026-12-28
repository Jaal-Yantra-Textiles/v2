import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { describeStorefrontStyles } from "../../../../../../../lib/storefront-shell"
import { adminPartnerWebsite } from "../helpers"

/**
 * GET /admin/partners/:id/storefront/shell/styles
 * Every style set_style accepts; drawn only on a store whose drawing is `shell`.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  await adminPartnerWebsite(req.params.id, req.scope)
  res.json({ styles: describeStorefrontStyles() })
}
