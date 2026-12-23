import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { readStoreCatalogue } from "../../../../../lib/storefront-shell-store"
import { getPartnerWebsite } from "../../helpers"
import { pageOf } from "../respond"

/**
 * GET /partners/storefront/shell/collections
 * The collections the calling partner's own shop may show: the only
 * collections a block may name (by `handle`).
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { partner } = await getPartnerWebsite(req.auth_context, req.scope)
  const { limit, offset, search } = pageOf(req)
  const { collections } = await readStoreCatalogue(req.scope, partner.id)
  const found = search
    ? collections.filter((c) => `${c.title} ${c.handle}`.toLowerCase().includes(search))
    : collections
  res.json({ collections: found.slice(offset, offset + limit), count: found.length, limit, offset })
}
