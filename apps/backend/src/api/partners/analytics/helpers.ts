import { AuthenticatedMedusaRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import {
  AnalyticsQuery,
  AnalyticsQueryInput,
  AnalyticsRange,
  AnalyticsScope,
  parseRange,
  resolveAnalyticsScope,
} from "../../../lib/partner-analytics"
import { getPartnerFromAuthContext } from "../helpers"

/** The caller's scope, range and query for every `/partners/analytics/*` read. */
export async function analyticsRequest(
  req: AuthenticatedMedusaRequest
): Promise<{ scope: AnalyticsScope; range: AnalyticsRange; q: AnalyticsQueryInput }> {
  const partner: any = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  }
  const parsed = AnalyticsQuery.safeParse(req.query ?? {})
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(", "))
  }
  const q = parsed.data
  const range = parseRange(q)
  const scope = await resolveAnalyticsScope(req.scope, partner, q.website_id)
  return { scope, range, q }
}
