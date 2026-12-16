import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listThemeKits } from "../../../../../../lib/storefront/theme-kits"

/** GET /partners/storefront/website/theme/kits — the style kits a shop can pick. */
export const GET = async (_req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  res.json({ kits: listThemeKits() })
}
