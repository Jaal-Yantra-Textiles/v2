/**
 * @route GET /partners/inventory-orders/:orderId/india-post-price
 * @scope partner
 *
 * What India Post charges to collect this parcel and take it to the order's
 * delivery place. Query: weight_grams, length, breadth, height (cm), and
 * from_location_id when it leaves from another of the partner's locations.
 *
 * `india_post_price.state`: "priced" (with `price` in rupees, and `by_hand`
 * when it is over what goes by itself), "not_offered" (with the `reason`) or
 * "unknown" (it could not be asked; the parcel can still be sent).
 */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { assertPartnerMaySendFrom, orderParcelEnds } from "../../../../../lib/courier-booking/book"
import { priceParcel, priceView, readPriceQuery } from "../../../../../lib/courier-booking/price"
import { assertPartnerOwnsInventoryOrder, getPartnerFromAuthContext } from "../../../helpers"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) return res.status(401).json({ error: "Partner authentication required" })
  await assertPartnerOwnsInventoryOrder(req.scope, req.params.orderId, partner.id)
  const { fromLocationId, ...parcel } = readPriceQuery(req.query)
  await assertPartnerMaySendFrom(req.scope, { partnerId: partner.id, locationId: fromLocationId, usual: null })
  const quote = await priceParcel(orderParcelEnds(req.scope, req.params.orderId, fromLocationId), parcel)
  return res.json({ india_post_price: priceView(quote) })
}
