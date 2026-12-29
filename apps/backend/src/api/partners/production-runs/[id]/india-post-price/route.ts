/**
 * @route GET /partners/production-runs/:id/india-post-price
 * @scope partner
 *
 * What India Post charges to collect this run's pieces and take them to
 * `to_location_id`, or to the place set for the run. The rest is as on
 * GET /partners/inventory-orders/:orderId/india-post-price.
 */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { assertPartnerMaySendFrom, refuseCustomerParcel, transferParcelEnds } from "../../../../../lib/courier-booking/book"
import { priceParcel, priceView, readPriceQuery } from "../../../../../lib/courier-booking/price"
import { retrieveRunForMaker } from "../../../../../lib/producer-run-access"
import { resolveRunGoodsLocation } from "../../../../../workflows/production-runs/create-production-run-transfer"
import { resolveTransferDestination } from "../../../../../workflows/production-runs/lib/run-send-to"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) return res.status(401).json({ error: "Partner authentication required" })
  const run = await retrieveRunForMaker(req.scope, req.params.id, partnerId)
  const { fromLocationId, toLocationId, ...parcel } = readPriceQuery(req.query)
  const usual = await resolveRunGoodsLocation(req.scope, run)
  await assertPartnerMaySendFrom(req.scope, { partnerId, locationId: fromLocationId, usual })
  const to = resolveTransferDestination({ run, requestedLocationId: toLocationId, audience: "partner" })
  if (to.kind === "customer") refuseCustomerParcel(to.orderId)
  const quote = await priceParcel(
    transferParcelEnds(req.scope, {
      fromLocationId: fromLocationId ?? usual,
      toLocationId: to.kind === "location" ? to.locationId : null,
    }),
    parcel
  )
  return res.json({ india_post_price: priceView(quote) })
}
