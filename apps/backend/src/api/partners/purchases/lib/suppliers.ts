import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { resolvePartnerHomeLocationById } from "../../lib/partner-home-location"
import { buyableItemIds } from "../../../../lib/partner-trade"

/**
 * #2732 — who a producer can buy materials from, and what each one stocks.
 * Shared by the producer's portal and the admin's replacement picker, so both
 * offer exactly the set `POST /partners/purchases` (and a replacement) accepts.
 */

/** Active partners with a warehouse to ship from, minus `excludeIds`. */
export async function listSupplierPartners(scope: any, excludeIds: string[] = []) {
  return (await listSupplierPartnersWithLocation(scope, excludeIds)).map(({ location_id: _l, ...s }) => s)
}

async function listSupplierPartnersWithLocation(scope: any, excludeIds: string[] = []) {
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
    .map(({ p, loc }) => ({
      id: p.id as string,
      name: p.name as string,
      handle: p.handle ?? null,
      logo: p.logo ?? null,
      location_id: loc.location_id as string,
    }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)))
}


/**
 * The inventory items with a level at the supplier's warehouse that other
 * partners may buy. Names, units and colour only: a supplier's stock
 * quantities are their business.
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
  const stocked = Array.from(new Set((levels ?? []).map((l: any) => l.inventory_item_id).filter(Boolean))) as string[]
  const labels = new Map<string, string>()
  const buyable = await buyableItemIds(scope, supplierId, stocked, labels)
  const ids = stocked.filter((id) => buyable.has(id))
  if (!ids.length) return []

  const { data: items } = await query.graph({
    entity: "inventory_item",
    fields: MATERIAL_FIELDS,
    filters: { id: ids },
  })
  return (items ?? [])
    .map((i: any) => withLabel(toSupplierMaterial(i), labels))
    .sort((a: any, b: any) => String(a.title).localeCompare(String(b.title)))
}

const MATERIAL_FIELDS = [
  "id",
  "title",
  "sku",
  "thumbnail",
  "raw_materials.name",
  "raw_materials.unit_of_measure",
  "raw_materials.color",
  "raw_materials.composition",
  "raw_materials.width",
  "raw_materials.unit_cost",
  "raw_materials.cost_currency",
  "raw_materials.minimum_order_quantity",
  "raw_materials.lead_time_days",
  "raw_materials.media",
]

/**
 * Photos of a material: `raw_materials.media.files` (URLs), then the inventory
 * item's thumbnail. `{ files: [] }` is a material nobody photographed.
 */
function materialPhotos(i: any, rm: any): string[] {
  const files: unknown[] = Array.isArray(rm?.media?.files) ? rm.media.files : []
  const urls = [...files, i.thumbnail].filter(
    (u): u is string => typeof u === "string" && /^https?:\/\//.test(u)
  )
  return Array.from(new Set(urls))
}

/**
 * One material as a buyer sees it. `unit_price` is the material's listed cost
 * per unit (`raw_materials.unit_cost`): a starting point the buyer can change,
 * since the purchase carries the price they agree with the supplier.
 */
function toSupplierMaterial(i: any) {
  const rm = Array.isArray(i.raw_materials) ? i.raw_materials[0] : i.raw_materials
  const cost = rm?.unit_cost
  return {
    id: i.id as string,
    title: (i.title ?? rm?.name ?? i.sku ?? i.id) as string,
    sku: i.sku ?? null,
    thumbnail: i.thumbnail ?? null,
    photos: materialPhotos(i, rm),
    unit: rm?.unit_of_measure ?? null,
    color: rm?.color ?? null,
    composition: rm?.composition || null,
    width: rm?.width || null,
    unit_price: typeof cost === "number" && cost > 0 ? cost : null,
    currency_code: rm?.cost_currency ? String(rm.cost_currency).toLowerCase() : null,
    minimum_order_quantity: rm?.minimum_order_quantity ?? null,
    lead_time_days: rm?.lead_time_days ?? null,
  }
}

/** #2935 — a product's stock row is named after the product, not "1 m". */
function withLabel<T extends { id: string; title: string }>(m: T, labels: Map<string, string>): T {
  const label = labels.get(m.id)
  return label ? { ...m, title: label } : m
}

/**
 * Every material a producer can buy, across all suppliers, each with who sells
 * it and where they are (#2732: "show photos, price per meter and who is
 * selling"). One row per supplier × material: the same item stocked by two
 * suppliers appears twice. Four queries whatever the number of suppliers.
 */
export async function listSupplierCatalog(scope: any, excludeIds: string[] = []) {
  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
  const suppliers = await listSupplierPartnersWithLocation(scope, excludeIds)
  if (!suppliers.length) return []
  const locationIds = Array.from(new Set(suppliers.map((s) => s.location_id)))

  const [{ data: locations }, { data: levels }] = await Promise.all([
    query.graph({
      entity: "stock_location",
      fields: ["id", "address.city", "address.province", "address.country_code"],
      filters: { id: locationIds },
    }),
    query.graph({
      entity: "inventory_level",
      fields: ["inventory_item_id", "location_id"],
      filters: { location_id: locationIds },
    }),
  ])
  const placeOf = new Map<string, string | null>(
    (locations ?? []).map((l: any) => [
      l.id,
      [l.address?.city, l.address?.province].filter(Boolean).join(", ") || null,
    ])
  )

  const itemIds = Array.from(
    new Set((levels ?? []).map((l: any) => l.inventory_item_id).filter(Boolean))
  ) as string[]
  if (!itemIds.length) return []
  const { data: items } = await query.graph({
    entity: "inventory_item",
    fields: MATERIAL_FIELDS,
    filters: { id: itemIds },
  })
  const itemById = new Map<string, any>((items ?? []).map((i: any) => [i.id, i]))

  const itemsAt = new Map<string, Set<string>>()
  for (const l of levels ?? []) {
    if (!l.inventory_item_id || !l.location_id) continue
    if (!itemsAt.has(l.location_id)) itemsAt.set(l.location_id, new Set())
    itemsAt.get(l.location_id)!.add(l.inventory_item_id)
  }

  // #2935 — per supplier: only what THEY let other partners buy.
  const labels = new Map<string, string>()
  const buyableBy = new Map<string, Set<string>>(
    await Promise.all(
      suppliers.map(async (s) => [s.id, await buyableItemIds(scope, s.id, Array.from(itemsAt.get(s.location_id) ?? []), labels)] as const)
    )
  )
  const rows: any[] = []
  for (const s of suppliers) {
    for (const itemId of itemsAt.get(s.location_id) ?? []) {
      if (!buyableBy.get(s.id)?.has(itemId)) continue
      const item = itemById.get(itemId)
      if (!item) continue
      rows.push({
        ...withLabel(toSupplierMaterial(item), labels),
        supplier: { id: s.id, name: s.name, logo: s.logo, place: placeOf.get(s.location_id) ?? null },
      })
    }
  }
  // Photographed and priced first: those are the ones a buyer can judge.
  const score = (r: any) => (r.photos.length ? 2 : 0) + (r.unit_price != null ? 1 : 0)
  return rows.sort(
    (a, b) => score(b) - score(a) || String(a.title).localeCompare(String(b.title))
  )
}
