/**
 * @route GET /partners/dropship-makers?q= — makers a seller can have drop-ship for them
 * @scope partner (producer plan)
 *
 * Active partners with a courier-ready warehouse who have not hidden
 * themselves (`lib/dropship-makers`), never the caller: city and state, what
 * they make, and their drop-ship record. A non-producer gets `producer:false`
 * and no makers, so the portal can explain instead of failing.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listDropshipMakers } from "../../../lib/dropship-makers"
import { PLAN_FEATURE_PRODUCER, partnerHasPlanFeature } from "../../../lib/partner-plan-features"
import { resolvePartnerHomeLocation } from "../lib/partner-home-location"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { partner } = await resolvePartnerHomeLocation(req.auth_context, req.scope)
  const producer = await partnerHasPlanFeature(req.scope, partner.id, PLAN_FEATURE_PRODUCER)
  if (!producer) return res.json({ producer, makers: [] })

  const q = String((req.query as any)?.q ?? "").slice(0, 100)
  const makers = await listDropshipMakers(req.scope, { excludePartnerId: partner.id, q })
  res.json({ producer, makers })
}
