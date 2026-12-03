/**
 * @route GET /partners/purchases/suppliers — who this producer can buy materials from (#2732)
 * @scope partner
 *
 * Active partners other than the caller that have a warehouse to ship from.
 * Also answers whether the caller may buy at all (`producer`) and whether they
 * have a warehouse to receive into, so the portal can explain instead of
 * failing on submit. A non-producer gets an empty supplier list.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { PLAN_FEATURE_PRODUCER, partnerHasPlanFeature } from "../../../../lib/partner-plan-features"
import { resolvePartnerHomeLocation } from "../../lib/partner-home-location"
import { listSupplierPartners } from "../lib/suppliers"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { partner, location_id } = await resolvePartnerHomeLocation(req.auth_context, req.scope)
  const producer = await partnerHasPlanFeature(req.scope, partner.id, PLAN_FEATURE_PRODUCER)
  const base = { producer, has_warehouse: !!location_id }
  if (!producer) {
    return res.json({ ...base, suppliers: [] })
  }

  const suppliers = await listSupplierPartners(req.scope, [partner.id])

  res.json({ ...base, suppliers })
}
