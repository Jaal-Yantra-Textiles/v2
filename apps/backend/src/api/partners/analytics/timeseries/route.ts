/**
 * @route GET /partners/analytics/timeseries — one metric per day or week, quiet buckets as 0 (#3062 slice 7)
 * @scope partner — only the caller's own websites and sales channels; aggregates only
 * Query: from, to (default last 30 days, max 366), website_id (one of theirs, else 404), bucket (day|week), metric (pageviews|visitors|sessions|orders)
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { analyticsTimeseries } from "../../../../lib/partner-analytics"
import { analyticsRequest } from "../helpers"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { scope, range, q } = await analyticsRequest(req)
  res.json(await analyticsTimeseries(req.scope, scope, range, q.bucket, q.metric))
}
