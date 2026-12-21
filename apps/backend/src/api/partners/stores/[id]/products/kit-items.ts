/**
 * Inventory kits on a partner product create: `variants[].inventory_items`
 * links a variant to EXISTING stock items, and every sale then reserves that
 * stock. Core links whatever id it is given, so without a check a partner could
 * kit their product onto another partner's (or JYT's) stock item and sell it.
 *
 * The create form's picker only offers items with stock at the partner's own
 * location (`GET /partners/inventory-items`); this is the same rule on the
 * server: every kit item must have a stock level at one of the partner store's
 * locations.
 */

/** PURE: every inventory item id a create body kits, deduplicated. */
export const kitItemIdsInBody = (
  body: Record<string, any> | null | undefined
): string[] => {
  const ids = new Set<string>()
  for (const variant of Array.isArray(body?.variants) ? body!.variants : []) {
    for (const item of Array.isArray(variant?.inventory_items)
      ? variant.inventory_items
      : []) {
      if (typeof item?.inventory_item_id === "string" && item.inventory_item_id) {
        ids.add(item.inventory_item_id)
      }
    }
  }
  return [...ids]
}

/** PURE: the kit item ids with no stock level at any of the partner's locations. */
export const foreignKitItemIds = (
  itemIds: string[],
  levels: Array<{ inventory_item_id: string; location_id: string }>,
  partnerLocationIds: Set<string>
): string[] =>
  itemIds.filter(
    (id) =>
      !levels.some(
        (l) => l.inventory_item_id === id && partnerLocationIds.has(l.location_id)
      )
  )
