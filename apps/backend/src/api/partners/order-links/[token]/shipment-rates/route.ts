import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { shipRatesViaLink } from "../../../../../lib/partner-order-link"
import { readOrderLink } from "../../respond"

const num = (v: unknown): number | undefined => {
  const n = v != null ? Number(v) : NaN
  return Number.isFinite(n) && n > 0 ? n : undefined
}

/**
 * PUBLIC (the token is the permission): courier prices for the parcel, as the
 * portal's "Get rates". READS ONLY: it asks the courier for prices and books
 * nothing. Rate-limited in middlewares.ts.
 *
 * @route GET /partners/order-links/:token/shipment-rates
 */
export const GET = async (req: MedusaRequest & { params: { token: string } }, res: MedusaResponse) => {
  const length = num(req.query.length)
  const breadth = num(req.query.breadth)
  const height = num(req.query.height)
  const carrier = typeof req.query.carrier === "string" && req.query.carrier ? req.query.carrier : undefined
  return readOrderLink(req, res, (link) =>
    shipRatesViaLink(req.scope, link, {
      carrier,
      weightGrams: num(req.query.weight_grams),
      dimensionsCm: length || breadth || height ? { length, breadth, height } : undefined,
    })
  )
}
