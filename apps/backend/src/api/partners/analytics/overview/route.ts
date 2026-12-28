/**
 * @route GET /partners/analytics/overview — visitors, sessions, page views, bounce rate, orders and conversion (#3062 slice 7)
 * @scope partner — only the caller's own websites and sales channels; aggregates only
 * Query: from, to (default last 30 days, max 366), website_id (one of theirs, else 404)
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { analyticsOverview } from "../../../../lib/partner-analytics"
import { analyticsRequest } from "../helpers"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { scope, range } = await analyticsRequest(req)
  res.json(await analyticsOverview(req.scope, scope, range))
}
