/**
 * @route GET /partners/makers/:makerId — #2753 S2b: one maker's card, for a producer.
 * @scope partner (producer plan)
 *
 * 404 unless the maker is open to work from other partners (and is not the
 * caller) — a closed maker's prices are not a producer's business.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { openMakers } from "../../../../lib/maker-search"
import { PLAN_FEATURE_PRODUCER, partnerHasPlanFeature } from "../../../../lib/partner-plan-features"
import { PARTNER_CAPABILITY_MODULE } from "../../../../modules/partner_capability"
import { PUBLIC_CARD } from "../../../../modules/partner_capability/lib/rate-kind"
import { attachCapabilityMedia } from "../../../../workflows/partner/capability-media"
import { requirePartner } from "../../capabilities/require-partner"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await requirePartner(req)
  const { makerId } = req.params
  const producer = await partnerHasPlanFeature(req.scope, partner.id, PLAN_FEATURE_PRODUCER)
  const open = producer && makerId !== partner.id ? await openMakers(req.scope, [makerId]) : new Map()
  const maker = open.get(makerId)
  if (!maker) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Maker not found")
  }

  const service: any = req.scope.resolve(PARTNER_CAPABILITY_MODULE)
  const [rates, samples] = await Promise.all([
    service.listPartnerCapabilityRates(
      { partner_id: makerId, status: "confirmed", ...PUBLIC_CARD },
      { order: { technique: "ASC", observed_at: "DESC" }, take: 200 }
    ),
    service.listPartnerCapabilitySamples({ partner_id: makerId }, { order: { captured_at: "DESC" }, take: 50 }),
  ])
  const withMedia = await attachCapabilityMedia(req.scope, samples)

  res.json({
    maker,
    rates,
    samples: (withMedia as any[]).map((s) => ({
      id: s.id,
      title: s.title,
      technique: s.technique,
      material: s.material,
      product_type: s.product_type,
      captured_at: s.captured_at,
      media: (s.media ?? []).map((m: any) => ({ id: m.id, url: m.url })),
    })),
  })
}
