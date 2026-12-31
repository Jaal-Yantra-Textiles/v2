import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { containerMakerOrderDeps, previewStockOrder } from "../../../../lib/jyt-link-maker-orders"
import { getPartnerFromAuthContext } from "../../helpers"
import type { PartnerStockOrderQuoteQuery } from "../validators"

/**
 * GET /partners/maker-stock-orders/quote?item_id=&quantity= — what buying these
 * pieces would cost the signed-in seller, shown before they buy: the pieces,
 * the courier, and what is set aside from their balance with JYT. Reads only.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  const { item_id, quantity } = req.validatedQuery as unknown as PartnerStockOrderQuoteQuery
  res.json({ quote: await previewStockOrder(containerMakerOrderDeps(req.scope), partner.id, { item_id, quantity }) })
}
