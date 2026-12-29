import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { buyerRequestView } from "../../../../lib/buying-requests/buyer-view"
import { createBuyingRequest, depositByToken } from "../../../../lib/buying-requests/create"
import { callingShop, depositOffer, shopTakesRequests } from "../../../../lib/buying-requests/settings"
import type { StoreCreateBuyingRequestType } from "./validators"

/**
 * POST /store/b2b/buying-requests (#2984)
 *
 * A buyer sends a request from a partner's shop. The answer holds `token`
 * (once: only its hash is kept) for photos and the status page, and `pay_url`
 * for the deposit. The partner sees nothing until that is paid.
 */
export const POST = async (req: MedusaRequest<StoreCreateBuyingRequestType>, res: MedusaResponse) => {
  const shop = await callingShop(req)
  if (!shop || !(await shopTakesRequests(req.scope, shop))) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This shop does not take buying requests.")
  }
  const offer = await depositOffer(req.scope, req.validatedBody.country_code)
  if (!offer) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "The deposit cannot be paid from your country just now. Please try again later or write to the shop."
    )
  }
  const { token } = await createBuyingRequest(req.scope, shop, offer, req.validatedBody)
  const found = await depositByToken(req.scope, shop, token)
  res.status(201).json({ request: buyerRequestView(found!.deposit, found!.enquiry), token })
}
