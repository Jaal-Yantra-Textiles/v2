import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { indiaPostPriceViaLink } from "../../../../../lib/partner-order-link"
import { readOrderLink } from "../../respond"

/**
 * PUBLIC (the token is the permission): India Post's price for the parcel.
 * READS ONLY. Rate-limited in middlewares.ts.
 *
 * @route GET /partners/order-links/:token/india-post-price
 */
export const GET = async (req: MedusaRequest & { params: { token: string } }, res: MedusaResponse) =>
  readOrderLink(req, res, async (link) => ({ india_post_price: await indiaPostPriceViaLink(req.scope, link, req.query) }))
