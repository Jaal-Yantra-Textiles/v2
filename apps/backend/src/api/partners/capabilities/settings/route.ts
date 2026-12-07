/**
 * #2753 S2a — "Take work from other partners".
 *
 * GET says what is stored AND what it means right now (`effective`): a maker
 * who never touched the switch but has a rate on their card IS findable, and
 * the screen must say so rather than show an unticked box.
 * POST stores true / false / null (null = back to "on once I have a rate").
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { acceptsPartnerWork, countPartnerRates } from "../../../../lib/partner-work-optin"
import { PARTNER_MODULE } from "../../../../modules/partner"
import { requirePartner } from "../require-partner"
import type { PartnerCapabilitySettingsReq } from "../validators"

const describe = async (scope: any, partnerId: string) => {
  const service: any = scope.resolve(PARTNER_MODULE)
  const partner = await service.retrievePartner(partnerId, { select: ["id", "accepts_partner_work", "dropship_listed"] })
  const rateCount = await countPartnerRates(scope, partnerId)
  const stored = partner?.accepts_partner_work ?? null
  return {
    accepts_partner_work: stored,
    effective: acceptsPartnerWork(stored, rateCount),
    rate_count: rateCount,
    // Shown to sellers looking for a maker to drop-ship (listed by default).
    dropship_listed: partner?.dropship_listed !== false,
  }
}

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await requirePartner(req)
  res.json({ settings: await describe(req.scope, partner.id) })
}

export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerCapabilitySettingsReq>,
  res: MedusaResponse
) => {
  const partner = await requirePartner(req)
  const body = req.validatedBody as PartnerCapabilitySettingsReq
  const service: any = req.scope.resolve(PARTNER_MODULE)
  const update: Record<string, unknown> = { id: partner.id }
  if (body.accepts_partner_work !== undefined) update.accepts_partner_work = body.accepts_partner_work
  if (body.dropship_listed !== undefined) update.dropship_listed = body.dropship_listed
  await service.updatePartners(update)
  res.json({ settings: await describe(req.scope, partner.id) })
}
