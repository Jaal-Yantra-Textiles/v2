/**
 * @route GET /partners/purchase-bills/:id — a producer's bill: purchases, payments, what is due (#2732)
 * @scope partner
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { getPartnerFromAuthContext } from "../../helpers"
import { readPurchaseBill } from "../lib/read-bill"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  }
  const bill = await readPurchaseBill(req.scope, partner.id, req.params.id)
  if (!bill) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Bill not found")
  }
  res.json({ bill })
}
