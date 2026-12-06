/**
 * @route GET /partners/makers — #2753 S2b: a producer finds someone to make their design.
 * @scope partner (producer plan)
 *
 * Only active makers who take work from other partners, never the caller, with
 * their CONFIRMED rates and sample photos. A non-producer gets `producer:false`
 * and no makers — the portal explains instead of failing (same as purchases).
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { searchMakers } from "../../../lib/maker-search"
import { PLAN_FEATURE_PRODUCER, partnerHasPlanFeature } from "../../../lib/partner-plan-features"
import { requirePartner } from "../capabilities/require-partner"
import type { PartnerSearchMakersQuery } from "./validators"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await requirePartner(req)
  const producer = await partnerHasPlanFeature(req.scope, partner.id, PLAN_FEATURE_PRODUCER)
  if (!producer) {
    return res.json({ producer, makers: [] })
  }
  const q = ((req as any).validatedQuery || {}) as PartnerSearchMakersQuery
  const makers = await searchMakers(req.scope, partner.id, q)
  res.json({ producer, makers })
}
