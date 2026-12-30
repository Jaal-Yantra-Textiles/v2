import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { readRequest } from "../../../../../lib/buying-requests/create"
import { callingShop, publicOffer, shopTakesRequests } from "../../../../../lib/buying-requests/settings"
import type { StoreBuyingRequestDepositType } from "../validators"

/**
 * POST /store/b2b/buying-requests/deposit
 *
 * The deposit on these pieces, before anything is sent. Saves nothing. Null
 * when the shop cannot take a deposit from this country.
 */
export const POST = async (req: MedusaRequest<StoreBuyingRequestDepositType>, res: MedusaResponse) => {
  const shop = await callingShop(req)
  if (!shop || !(await shopTakesRequests(req.scope, shop))) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This shop does not take buying requests.")
  }
  const { offer } = await readRequest(req.scope, shop, req.validatedBody)
  res.json({ deposit: offer ? publicOffer(offer) : null })
}
