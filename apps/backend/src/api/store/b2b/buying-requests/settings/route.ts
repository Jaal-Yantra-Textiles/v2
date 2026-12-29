import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { callingShop, depositOffer, shopTakesRequests } from "../../../../../lib/buying-requests/settings"

/**
 * GET /store/b2b/buying-requests/settings?country=in
 *
 * Does this shop take buying requests, and what deposit does a buyer in this
 * country pay? `enabled` is the partner's switch; `deposit` is null when the
 * shop has no way to take it there, and then it cannot take a request either.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const shop = await callingShop(req)
  if (!shop || !(await shopTakesRequests(req.scope, shop))) {
    return res.json({ enabled: false, deposit: null })
  }
  const offer = await depositOffer(req.scope, String(req.query.country ?? ""))
  res.json({
    enabled: true,
    shop_name: shop.partner.name,
    deposit: offer ? { amount: offer.amount, currency_code: offer.currency_code, refund_days: offer.refund_days } : null,
  })
}
