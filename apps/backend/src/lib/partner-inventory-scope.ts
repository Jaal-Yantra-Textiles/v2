import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { getPartnerFromAuthContext } from "../api/partners/helpers"
import { isStoreInstance } from "./instance-profile"
import { isPickupOnlyLocation } from "../workflows/production-runs/lib/partner-location"

/**
 * Who may see and change which inventory through `/partners/inventory/*`
 * (#3062 slice 6).
 *
 * **Shared JYT.** A partner works only at locations that are THEIRS:
 *   - every stock location linked to them (partner → stock_location, #2053),
 *     except pickup-only addresses, and
 *   - their stores' default locations.
 * JYT's own (core) locations are never theirs, even if linked by mistake.
 *
 * An inventory item is theirs to SEE when it has a level at one of their
 * locations. It is theirs to EDIT or DELETE only when every level it has is at
 * their locations: an item that also stands at JYT's warehouse or another
 * partner's (JYT fabric sent to a maker is the same item id at both ends) is
 * shared, and its title/SKU/dimensions are not one partner's to change.
 *
 * Even at their own location, some stock is JYT's: a live JYT-material line or
 * an active earmark sitting there. Those levels (and the reservations those
 * records hold) are refused for writes.
 *
 * **Dedicated store** (`JYT_INSTANCE_PROFILE=store`). The whole server is the
 * partner's: every location is theirs and nothing is held by JYT on it.
 *
 * Anything outside the scope answers 404, never 403: do not confirm that a
 * record exists to someone it is not for.
 */
export type InventoryScope = {
  /** The partner's locations. `null` = every location (dedicated store). */
  locationIds: string[] | null
  open: boolean
}

export const notFound = (what: string) =>
  new MedusaError(MedusaError.Types.NOT_FOUND, `${what} not found`)

/** PURE: a partner's own locations from their links and stores, minus JYT's core ones. */
export function ownedLocationIdsFrom(input: {
  linked: Array<{ id?: string | null; metadata?: Record<string, unknown> | null } | null> | null | undefined
  storeDefaults: Array<string | null | undefined> | null | undefined
  core: Iterable<string>
}): string[] {
  const core = new Set(input.core)
  const ids = new Set<string>()
  for (const l of input.linked ?? []) {
    if (l?.id && !isPickupOnlyLocation(l)) ids.add(l.id)
  }
  for (const id of input.storeDefaults ?? []) if (id) ids.add(id)
  for (const id of core) ids.delete(id)
  return Array.from(ids).sort()
}

/** JYT's own warehouses. Empty where the module is not loaded. */
async function coreLocationIds(container: MedusaContainer): Promise<string[]> {
  try {
    const svc: any = container.resolve("location_ownership")
    const rows = await svc.listLocationOwnerships({ is_core: true }, { take: null })
    return (rows ?? []).map((r: any) => r.stock_location_id).filter(Boolean)
  } catch {
    return []
  }
}

export async function resolveInventoryScope(container: MedusaContainer, partnerId: string): Promise<InventoryScope> {
  if (isStoreInstance()) return { locationIds: null, open: true }
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const [{ data }, core] = await Promise.all([
    query.graph({
      entity: "partners",
      fields: ["id", "stock_locations.id", "stock_locations.metadata", "stores.default_location_id"],
      filters: { id: partnerId },
    }),
    coreLocationIds(container),
  ])
  const p = data?.[0]
  return {
    locationIds: ownedLocationIdsFrom({
      linked: p?.stock_locations ?? [],
      storeDefaults: (p?.stores ?? []).map((s: any) => s?.default_location_id),
      core,
    }),
    open: false,
  }
}

export const ownsLocation = (scope: InventoryScope, locationId: string | null | undefined): boolean =>
  !!locationId && (scope.locationIds === null || scope.locationIds.includes(locationId))

export function assertOwnsLocation(scope: InventoryScope, locationId: string | null | undefined) {
  if (!ownsLocation(scope, locationId)) throw notFound("Stock location")
}

/** Location filter for a list: the asked-for ones that are theirs, applied last. */
export function scopedLocationFilter(scope: InventoryScope, asked?: string | string[] | null): string[] | null {
  const want = asked == null || asked === "" ? null : (Array.isArray(asked) ? asked : [asked]).filter(Boolean)
  if (scope.locationIds === null) return want && want.length ? want : null
  if (!want || !want.length) return scope.locationIds
  return want.filter((id) => scope.locationIds!.includes(id))
}

/** Item ids with at least one level at the given locations (null = all items). */
export async function itemIdsAtLocations(container: MedusaContainer, locationIds: string[] | null): Promise<string[] | null> {
  if (locationIds === null) return null
  if (!locationIds.length) return []
  const inv: any = container.resolve(Modules.INVENTORY)
  const levels = await inv.listInventoryLevels({ location_id: locationIds }, { select: ["inventory_item_id"], take: null })
  return Array.from(new Set((levels ?? []).map((l: any) => l.inventory_item_id).filter(Boolean))) as string[]
}

export type ScopedItem = { item: any; levels: any[]; ownLevels: any[]; exclusive: boolean }

/** The item if the partner may see it; 404 otherwise. */
export async function retrieveScopedItem(container: MedusaContainer, scope: InventoryScope, itemId: string): Promise<ScopedItem> {
  const inv: any = container.resolve(Modules.INVENTORY)
  const item = await inv.retrieveInventoryItem(itemId).catch(() => null)
  if (!item) throw notFound("Inventory item")
  const levels: any[] = await inv.listInventoryLevels({ inventory_item_id: itemId }, { take: null })
  const ownLevels = levels.filter((l) => ownsLocation(scope, l.location_id))
  if (!ownLevels.length && scope.locationIds !== null) throw notFound("Inventory item")
  return { item, levels, ownLevels, exclusive: ownLevels.length === levels.length }
}

export function assertExclusive(s: ScopedItem) {
  if (!s.exclusive) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This item is also stocked outside your locations (for example JYT fabric sent to you), so its details can't be changed or deleted here. You can still adjust your own stock of it."
    )
  }
}

/**
 * PURE: products behind an item that are not the partner's — a product is
 * theirs when it is sold in one of their stores' channels.
 */
export function foreignProductIds(
  variants: Array<{ product?: { id?: string | null; sales_channels?: Array<{ id?: string | null } | null> | null } | null } | null> | null | undefined,
  ownChannelIds: Iterable<string>
): string[] {
  const own = new Set(ownChannelIds)
  const out = new Set<string>()
  for (const v of variants ?? []) {
    const product = v?.product
    if (!product?.id) continue
    const channels = (product.sales_channels ?? []).map((c) => c?.id).filter(Boolean) as string[]
    if (!channels.some((c) => own.has(c))) out.add(product.id)
  }
  return Array.from(out)
}

/**
 * 🔴 An item behind a product that is NOT the partner's (JYT's, or another
 * partner's) is read-only to them, even when its only stock sits at their
 * location — the drop-ship shape (#3096): JYT's kurta, stocked at the maker.
 * Levels alone cannot tell; who owns the product can. They still count and
 * adjust their own stock of it (the level routes do not call this). #3131.
 */
export async function assertItemNotBehindForeignProduct(
  container: MedusaContainer,
  scope: InventoryScope,
  partnerId: string,
  itemId: string
) {
  if (scope.open) return
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const [{ data: items }, { data: partners }] = await Promise.all([
    query.graph({
      entity: "inventory_items",
      fields: ["id", "variants.id", "variants.product.id", "variants.product.sales_channels.id"],
      filters: { id: itemId },
    }),
    query.graph({ entity: "partners", fields: ["id", "stores.default_sales_channel_id"], filters: { id: partnerId } }),
  ])
  const ownChannels = ((partners?.[0]?.stores ?? []) as any[]).map((s) => s?.default_sales_channel_id).filter(Boolean)
  if (foreignProductIds(items?.[0]?.variants ?? [], ownChannels).length) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This item is the stock of a product that is not yours (for example a JYT product you ship for), so its details can't be changed or deleted here. You can still count and adjust your own stock of it."
    )
  }
}

const key = (itemId: string, locationId: string) => `${itemId}@${locationId}`

/**
 * Stock at the partner's location that is JYT's: a live JYT-material line or an
 * active earmark. Returns `item@location` keys and the reservation ids those
 * records hold. Empty on a dedicated store and where the module is not loaded.
 */
export async function jytHeldStock(
  container: MedusaContainer,
  scope: InventoryScope,
  filter: { inventory_item_id?: string | string[]; location_id?: string | string[] }
): Promise<{ keys: Set<string>; reservationIds: Set<string> }> {
  const keys = new Set<string>()
  const reservationIds = new Set<string>()
  if (scope.open) return { keys, reservationIds }
  let svc: any
  try {
    svc = container.resolve("inventory_orders")
  } catch {
    return { keys, reservationIds }
  }
  const where: Record<string, any> = {}
  if (filter.inventory_item_id) where.inventory_item_id = filter.inventory_item_id
  if (filter.location_id) where.location_id = filter.location_id
  const [lines, earmarks] = await Promise.all([
    svc.listPurchaseBillMaterials
      ? svc.listPurchaseBillMaterials({ ...where, status: ["awaiting_payment", "active"] }, { take: null }).catch(() => [])
      : [],
    svc.listMaterialEarmarks ? svc.listMaterialEarmarks({ ...where, status: "active" }, { take: null }).catch(() => []) : [],
  ])
  for (const r of [...(lines ?? []), ...(earmarks ?? [])] as any[]) {
    if (r?.inventory_item_id && r?.location_id) keys.add(key(r.inventory_item_id, r.location_id))
    if (r?.reservation_id) reservationIds.add(r.reservation_id)
  }
  return { keys, reservationIds }
}

export async function assertNotJytHeld(
  container: MedusaContainer,
  scope: InventoryScope,
  itemId: string,
  locationIds: string[]
) {
  if (scope.open || !locationIds.length) return
  const held = await jytHeldStock(container, scope, { inventory_item_id: itemId, location_id: locationIds })
  const hit = locationIds.find((l) => held.keys.has(key(itemId, l)))
  if (hit) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Part of this stock at that location is JYT's (JYT fabric or stock set aside for you). It moves through the material flow, not by hand."
    )
  }
}

/** The signed-in partner and their inventory scope; 401 without a partner. */
export async function requireInventoryPartner(req: any): Promise<{ partner: any; scope: InventoryScope }> {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  return { partner, scope: await resolveInventoryScope(req.scope, partner.id) }
}

/** PURE: an item as the partner sees it — only their levels, with totals from those. */
export function presentItem(item: any, ownLevels: any[]) {
  const sum = (f: string) => ownLevels.reduce((a, l) => a + (Number(l?.[f]) || 0), 0)
  return {
    ...item,
    location_levels: ownLevels,
    stocked_quantity: sum("stocked_quantity"),
    reserved_quantity: sum("reserved_quantity"),
    incoming_quantity: sum("incoming_quantity"),
    available_quantity: sum("stocked_quantity") - sum("reserved_quantity"),
  }
}

/** PURE: `?limit=&offset=&order=` the way Medusa's admin lists read them. */
export function pageFrom(q: Record<string, any>) {
  const limit = Math.min(Math.max(Number(q.limit) || 20, 1), 200)
  const offset = Math.max(Number(q.offset) || 0, 0)
  let order: Record<string, "ASC" | "DESC"> = { created_at: "DESC" }
  if (typeof q.order === "string" && /^-?[a-z_]+$/.test(q.order)) {
    order = q.order.startsWith("-") ? { [q.order.slice(1)]: "DESC" } : { [q.order]: "ASC" }
  }
  return { limit, offset, order }
}
