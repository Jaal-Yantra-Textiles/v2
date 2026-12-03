/**
 * @route GET /partners/purchases/suppliers/:id/materials — what a supplier stocks (#2732)
 * @scope partner (producer plan only)
 *
 * The inventory items with a level at the supplier's warehouse — the same set
 * `POST /partners/purchases` accepts. Names, units and colour only: a
 * supplier's stock quantities are their business, not the buyer's.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { PLAN_FEATURE_PRODUCER, partnerHasPlanFeature } from "../../../../../../lib/partner-plan-features"
import { getPartnerFromAuthContext } from "../../../../helpers"
import { resolvePartnerHomeLocationById } from "../../../../lib/partner-home-location"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  }
  if (!(await partnerHasPlanFeature(req.scope, partner.id, PLAN_FEATURE_PRODUCER))) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Buying materials from other partners is part of the producer plan."
    )
  }

  const supplierId = req.params.id
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: sup } = await query.graph({
    entity: "partners",
    fields: ["id", "status"],
    filters: { id: supplierId },
  })
  if (!sup?.[0] || sup[0].status !== "active" || supplierId === partner.id) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Supplier not found")
  }

  const { location_id } = await resolvePartnerHomeLocationById(req.scope, supplierId)
  if (!location_id) {
    return res.json({ materials: [] })
  }

  const { data: levels } = await query.graph({
    entity: "inventory_level",
    fields: ["inventory_item_id"],
    filters: { location_id },
  })
  const ids = Array.from(new Set((levels ?? []).map((l: any) => l.inventory_item_id).filter(Boolean)))
  if (!ids.length) {
    return res.json({ materials: [] })
  }

  const { data: items } = await query.graph({
    entity: "inventory_item",
    fields: ["id", "title", "sku", "thumbnail", "raw_materials.unit_of_measure", "raw_materials.color", "raw_materials.name"],
    filters: { id: ids },
  })
  const materials = (items ?? [])
    .map((i: any) => {
      const rm = Array.isArray(i.raw_materials) ? i.raw_materials[0] : i.raw_materials
      return {
        id: i.id,
        title: i.title ?? rm?.name ?? i.sku ?? i.id,
        sku: i.sku ?? null,
        thumbnail: i.thumbnail ?? null,
        unit: rm?.unit_of_measure ?? null,
        color: rm?.color ?? null,
      }
    })
    .sort((a: any, b: any) => String(a.title).localeCompare(String(b.title)))

  res.json({ materials })
}
