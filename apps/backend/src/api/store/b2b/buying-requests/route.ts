import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { buyerRequestView } from "../../../../lib/buying-requests/buyer-view"
import { askOfRequest } from "../../../../lib/price-asks/buyer"
import { shopPrivacy, WRITE_TO_JYT } from "../../../../lib/price-asks/private-shop"
import { createBuyingRequest, depositByToken, readRequest } from "../../../../lib/buying-requests/create"
import { callingShop, publicOffer, shopTakesRequests } from "../../../../lib/buying-requests/settings"
import type { StoreCreateBuyingRequestType } from "./validators"

/**
 * POST /store/b2b/buying-requests (#2984)
 *
 * A buyer sends a request from a partner's shop. The answer holds `token`
 * (once: only its hash is kept) for photos and the status page, and `pay_url`
 * for the deposit. The partner sees nothing until that is paid.
 *
 * The deposit is worked out here from our own prices. When it is not what the
 * buyer's page showed (`shown_deposit`), nothing is saved: 409 with the new one.
 */
export const POST = async (req: MedusaRequest<StoreCreateBuyingRequestType>, res: MedusaResponse) => {
  const shop = await callingShop(req)
  if (!shop || !(await shopTakesRequests(req.scope, shop))) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This shop does not take buying requests.")
  }
  const body = req.validatedBody
  if (body.price_in_mind && !(await shopPrivacy(req.scope, shop.partner.id)).open) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, WRITE_TO_JYT)
  }
  const { lines, offer } = await readRequest(req.scope, shop, body)
  if (!offer) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "The deposit cannot be paid from your country just now. Please try again later or write to the shop."
    )
  }
  // A page that sends no amount showed the smallest one, from the settings.
  if (Math.abs((body.shown_deposit ?? offer.min_amount) - offer.amount) > 0.001) {
    return res.status(409).json({
      type: "deposit_changed",
      message: "The deposit changed since you opened this page. Please check the new amount and send again.",
      deposit: publicOffer(offer),
    })
  }
  const { token } = await createBuyingRequest(req.scope, shop, { lines, offer }, body)
  const found = await depositByToken(req.scope, shop, token)
  res.status(201).json({ request: buyerRequestView(found!.deposit, found!.enquiry, await askOfRequest(req.scope, found!.enquiry.id, shop.partner.id)), token })
}
