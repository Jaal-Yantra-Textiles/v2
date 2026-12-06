import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { listMakerProducts } from "../../../lib/maker-products"
import { tryGetPartnerSalesChannelId } from "../helpers"

/**
 * GET /partners/maker-products (#2732) — products this partner makes that are
 * listed on OTHER partners' stores. Only what the maker needs to find them;
 * no prices or stock.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { partner, salesChannelId } = await tryGetPartnerSalesChannelId(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Not signed in as a partner")
  const products = await listMakerProducts(req.scope, partner.id, salesChannelId ?? null)
  res.json({ products, count: products.length })
}
