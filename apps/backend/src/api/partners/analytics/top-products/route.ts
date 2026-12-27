/**
 * @route GET /partners/analytics/top-products — product pages: views, visitors, add to cart, orders, pieces (#3062 slice 7)
 * @scope partner — only the caller's own websites and sales channels; aggregates only
 * Query: from, to (default last 30 days, max 366), website_id (one of theirs, else 404), limit
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { analyticsTopProducts } from "../../../../lib/partner-analytics"
import { analyticsRequest } from "../helpers"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { scope, range, q } = await analyticsRequest(req)
  res.json(await analyticsTopProducts(req.scope, scope, range, q.limit))
}
