/**
 * @route GET /admin/inventory-items/raw-materials/partner-prices
 *
 * Partner LOCAL materials and the price each partner gave for them — the
 * admin's queue for approving those prices into `unit_cost`
 * (lib/partner-local-materials.ts). Defaults to `status=pending`.
 *
 * Query: status? (pending | approved | rejected | all), partner_id?
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { localMaterialOwner } from "../../../../../lib/partner-local-materials"
import { getAllInventoryWithRawMaterial } from "../../[id]/rawmaterials/helpers"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const q = (req.query ?? {}) as Record<string, string | undefined>
  const status = q.status ?? "pending"
  const partnerFilter = q.partner_id

  const rows = (await getAllInventoryWithRawMaterial(req.scope, {}, ["*"] as any)).filter(
    (row: any) => {
      const owner = localMaterialOwner(row?.raw_materials?.metadata, row?.inventory_item?.metadata)
      if (!owner) return false
      if (partnerFilter && owner !== partnerFilter) return false
      const price = row?.raw_materials?.metadata?.partner_price
      if (status === "all") return true
      return price?.status === status
    }
  )

  const partnerIds = [
    ...new Set(
      rows.map((r: any) =>
        localMaterialOwner(r?.raw_materials?.metadata, r?.inventory_item?.metadata)
      )
    ),
  ].filter(Boolean) as string[]
  const names: Record<string, string> = {}
  if (partnerIds.length) {
    const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "partners",
      fields: ["id", "name"],
      filters: { id: partnerIds },
    })
    for (const p of data || []) names[p.id] = p.name
  }

  const materials = rows.map((r: any) => {
    const rm = r.raw_materials || {}
    const owner = localMaterialOwner(rm.metadata, r?.inventory_item?.metadata)!
    return {
      inventory_item_id: r.inventory_item_id,
      raw_material_id: rm.id,
      name: rm.name,
      unit_of_measure: rm.unit_of_measure,
      color: rm.color,
      unit_cost: rm.unit_cost ?? null,
      partner_price: rm.metadata?.partner_price ?? null,
      partner_id: owner,
      partner_name: names[owner] ?? null,
    }
  })

  res.json({ materials, count: materials.length })
}
