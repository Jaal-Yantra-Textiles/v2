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
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { PLAN_FEATURE_PRODUCER, partnerHasPlanFeature } from "../../../../lib/partner-plan-features"
import { resolvePartnerHomeLocation, resolvePartnerHomeLocationById } from "../../lib/partner-home-location"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { partner, location_id } = await resolvePartnerHomeLocation(req.auth_context, req.scope)
  const producer = await partnerHasPlanFeature(req.scope, partner.id, PLAN_FEATURE_PRODUCER)
  const base = { producer, has_warehouse: !!location_id }
  if (!producer) {
    return res.json({ ...base, suppliers: [] })
  }

  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "partners",
    fields: ["id", "name", "handle", "logo"],
    filters: { status: "active" },
  })
  const others = (data ?? []).filter((p: any) => p.id !== partner.id)
  const withWarehouse = await Promise.all(
    others.map(async (p: any) => ({
      p,
      loc: await resolvePartnerHomeLocationById(req.scope, p.id).catch(() => ({ location_id: null })),
    }))
  )
  const suppliers = withWarehouse
    .filter(({ loc }) => !!loc.location_id)
    .map(({ p }) => ({ id: p.id, name: p.name, handle: p.handle, logo: p.logo ?? null }))
    .sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)))

  res.json({ ...base, suppliers })
}
