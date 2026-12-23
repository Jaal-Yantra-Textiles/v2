import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { readStoreCatalogue } from "../../../../../lib/storefront-shell-store"
import { getPartnerWebsite } from "../../helpers"
import { pageOf } from "../respond"

/**
 * GET /partners/storefront/shell/products
 * The published products of the calling partner's own shop: the only products
 * a block may name (by `handle`).
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { partner } = await getPartnerWebsite(req.auth_context, req.scope)
  const { limit, offset, search } = pageOf(req)
  const { products } = await readStoreCatalogue(req.scope, partner.id)
  const found = search
    ? products.filter((p) => `${p.title} ${p.handle}`.toLowerCase().includes(search))
    : products
  res.json({ products: found.slice(offset, offset + limit), count: found.length, limit, offset })
}
