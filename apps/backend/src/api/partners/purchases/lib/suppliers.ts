import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { resolvePartnerHomeLocationById } from "../../lib/partner-home-location"

/**
 * #2732 — who a producer can buy materials from, and what each one stocks.
 * Shared by the producer's portal and the admin's replacement picker, so both
 * offer exactly the set `POST /partners/purchases` (and a replacement) accepts.
 */

/** Active partners with a warehouse to ship from, minus `excludeIds`. */
export async function listSupplierPartners(scope: any, excludeIds: string[] = []) {
  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "partners",
    fields: ["id", "name", "handle", "logo"],
    filters: { status: "active" },
  })
  const skip = new Set(excludeIds.filter(Boolean))
  const others = (data ?? []).filter((p: any) => !skip.has(p.id))
  const withWarehouse = await Promise.all(
    others.map(async (p: any) => ({
      p,
      loc: await resolvePartnerHomeLocationById(scope, p.id).catch(() => ({ location_id: null })),
    }))
  )
  return withWarehouse
    .filter(({ loc }) => !!loc.location_id)
    .map(({ p }) => ({ id: p.id as string, name: p.name as string, handle: p.handle ?? null, logo: p.logo ?? null }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)))
}

/**
 * The inventory items with a level at the supplier's warehouse. Names, units
 * and colour only: a supplier's stock quantities are their business.
 */
export async function listSupplierMaterials(scope: any, supplierId: string) {
  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { location_id } = await resolvePartnerHomeLocationById(scope, supplierId)
  if (!location_id) return []

  const { data: levels } = await query.graph({
    entity: "inventory_level",
    fields: ["inventory_item_id"],
    filters: { location_id },
  })
  const ids = Array.from(new Set((levels ?? []).map((l: any) => l.inventory_item_id).filter(Boolean)))
  if (!ids.length) return []

  const { data: items } = await query.graph({
    entity: "inventory_item",
    fields: ["id", "title", "sku", "thumbnail", "raw_materials.unit_of_measure", "raw_materials.color", "raw_materials.name"],
    filters: { id: ids },
  })
  return (items ?? [])
    .map((i: any) => {
      const rm = Array.isArray(i.raw_materials) ? i.raw_materials[0] : i.raw_materials
      return {
        id: i.id as string,
        title: (i.title ?? rm?.name ?? i.sku ?? i.id) as string,
        sku: i.sku ?? null,
        thumbnail: i.thumbnail ?? null,
        unit: rm?.unit_of_measure ?? null,
        color: rm?.color ?? null,
      }
    })
    .sort((a: any, b: any) => String(a.title).localeCompare(String(b.title)))
}
