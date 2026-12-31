/**
 * #2753 S2a — a maker's own rate card.
 *
 * GET lists the caller's rates; POST adds one. The partner is ALWAYS the
 * caller (never the body), and what they write is `partner_quoted` +
 * `confirmed`: live straight away, labelled as the maker's own number
 * (founder 2026-12-04). Capability search only counts confirmed rates, so a
 * `proposed` default would make the card invisible to producers.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { PARTNER_CAPABILITY_MODULE } from "../../../../modules/partner_capability"
import { MAKERS_OWN } from "../../../../modules/partner_capability/lib/rate-kind"
import { RATE_UNITS, TECHNIQUES } from "../../../../modules/partner_capability/lib/techniques"
import { createCapabilityRateWorkflow } from "../../../../workflows/partner/capability-rates"
import { requirePartner } from "../require-partner"
import type {
  PartnerCreateCapabilityRateReq,
  PartnerListCapabilityRatesQuery,
} from "../validators"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await requirePartner(req)
  const q = ((req as any).validatedQuery || req.query || {}) as PartnerListCapabilityRatesQuery
  const service: any = req.scope.resolve(PARTNER_CAPABILITY_MODULE)
  const filters: Record<string, unknown> = { partner_id: partner.id, ...MAKERS_OWN }
  if (q.technique) filters.technique = q.technique
  const [rates, count] = await service.listAndCountPartnerCapabilityRates(filters, {
    order: { technique: "ASC", observed_at: "DESC" },
    take: 200,
  })
  // The vocabulary rides along so the screen never keeps its own copy of it:
  // a slug the UI invented would be refused by the write.
  res.json({
    rates,
    count,
    techniques: TECHNIQUES.map((t) => ({ slug: t.slug, label: t.label })),
    units: RATE_UNITS,
  })
}

export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerCreateCapabilityRateReq>,
  res: MedusaResponse
) => {
  const partner = await requirePartner(req)
  const { result } = await createCapabilityRateWorkflow(req.scope).run({
    input: {
      ...(req.validatedBody as PartnerCreateCapabilityRateReq),
      partner_id: partner.id,
      source: "partner_quoted",
      status: "confirmed",
      observed_at: new Date(),
    },
  })
  res.status(201).json(result)
}
