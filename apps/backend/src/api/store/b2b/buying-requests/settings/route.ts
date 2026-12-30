import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { callingShop, depositOffer, publicOffer, shopTakesRequests } from "../../../../../lib/buying-requests/settings"
import { PRICE_CONTACT, shopPrivacy } from "../../../../../lib/price-asks/private-shop"

/**
 * GET /store/b2b/buying-requests/settings?country=in
 *
 * Does this shop take buying requests, and what deposit does a buyer in this
 * country pay at least? `enabled` is the partner's switch; `deposit` is null when the
 * shop has no way to take it there, and then it cannot take a request either.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const shop = await callingShop(req)
  if (!shop || !(await shopTakesRequests(req.scope, shop))) {
    return res.json({ enabled: false, deposit: null })
  }
  const offer = await depositOffer(req.scope, String(req.query.country ?? ""))
  const price = await shopPrivacy(req.scope, shop.partner.id)
  res.json({
    enabled: true,
    shop_name: shop.partner.name,
    // May a price for JYT alone be typed here? When not, who to write to instead.
    price_box: price.open,
    price_contact: price.open ? null : PRICE_CONTACT,
    deposit: offer ? publicOffer(offer) : null,
  })
}
