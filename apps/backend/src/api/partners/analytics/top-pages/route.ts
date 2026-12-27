/**
 * @route GET /partners/analytics/top-pages — most-viewed pages (#3062 slice 7)
 * @scope partner — only the caller's own websites and sales channels; aggregates only
 * Query: from, to (default last 30 days, max 366), website_id (one of theirs, else 404), limit (1-100, default 10)
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { analyticsTopPages } from "../../../../lib/partner-analytics"
import { analyticsRequest } from "../helpers"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { scope, range, q } = await analyticsRequest(req)
  res.json(await analyticsTopPages(req.scope, scope, range, q.limit))
}
