/**
 * @route GET /partners/purchases/:id — one of this partner's material purchases (#2732)
 * @scope partner
 *
 * 404 for an order that is not theirs as buyer, exactly as for one that does
 * not exist.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { getPartnerFromAuthContext } from "../../helpers"
import { getPartnerPurchase } from "../lib/read-purchases"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  }
  const purchase = await getPartnerPurchase(req.scope, partner.id, req.params.id)
  if (!purchase) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Purchase not found")
  }
  res.json({ purchase })
}
