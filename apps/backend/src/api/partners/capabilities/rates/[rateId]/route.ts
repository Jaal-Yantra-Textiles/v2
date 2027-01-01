/**
 * #2753 S2a — edit or remove one of your own rates.
 *
 * The workflows look the rate up THROUGH the partner, so another partner's
 * rate id 404s. An edit re-stamps the row as the maker's own number as of
 * today: whatever the row said before (even our admin estimate), the price the
 * maker just typed is theirs, and `observed_at` is when it became true.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import {
  deleteCapabilityRateWorkflow,
  updateCapabilityRateWorkflow,
} from "../../../../../workflows/partner/capability-rates"
import { requirePartner } from "../../require-partner"
import type { PartnerUpdateCapabilityRateReq } from "../../validators"

export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerUpdateCapabilityRateReq>,
  res: MedusaResponse
) => {
  const partner = await requirePartner(req)
  const { result } = await updateCapabilityRateWorkflow(req.scope).run({
    input: {
      ...(req.validatedBody as PartnerUpdateCapabilityRateReq),
      partner_id: partner.id,
      rate_id: req.params.rateId,
      by_partner: true,
      source: "partner_quoted",
      status: "confirmed",
      observed_at: new Date(),
    },
  })
  res.json(result)
}

export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await requirePartner(req)
  const { result } = await deleteCapabilityRateWorkflow(req.scope).run({
    input: { partner_id: partner.id, rate_id: req.params.rateId, by_partner: true },
  })
  res.json(result)
}
