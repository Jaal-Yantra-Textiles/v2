import { MedusaContainer } from "@medusajs/framework"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { partnerStoreLocationIds, tryGetPartnerStore } from "../helpers"
import { resolvePartnerHomeLocation } from "../lib/partner-home-location"

/**
 * The stock locations a partner may reserve stock at: their store's locations
 * (default location + every location on the store's channel) and their home
 * location (store-less partners' linked warehouse, #2286). Empty when the
 * partner has neither — callers then refuse (fail closed).
 */
export const partnerReservableLocationIds = async (
  authContext: { actor_id?: string | null } | undefined,
  container: MedusaContainer
): Promise<Set<string>> => {
  const { store } = await tryGetPartnerStore(authContext, container)
  const ids = store ? await partnerStoreLocationIds(store, container) : new Set<string>()
  const { location_id } = await resolvePartnerHomeLocation(authContext, container)
  if (location_id) ids.add(location_id)
  return ids
}

/** PURE: may a reservation sit at this location for this partner? */
export const reservationLocationAllowed = (
  locationId: string | null | undefined,
  allowed: Set<string>
): boolean => !!locationId && allowed.has(locationId)

/** PURE: the location a reservation ends up at after an update. */
export const mergedReservationLocation = (
  existing: { location_id?: string | null } | null | undefined,
  update: { location_id?: string | null } | null | undefined
): string | null =>
  (update?.location_id !== undefined && update?.location_id !== null
    ? update.location_id
    : existing?.location_id) ?? null

/**
 * Throws NOT_FOUND unless the location is one of the partner's and the item
 * has an inventory level there (no reserving JYT's or another partner's
 * stock, no reserving an item that isn't stocked at the location).
 */
export const assertPartnerCanReserveAt = async (
  container: MedusaContainer,
  args: { allowed: Set<string>; locationId: string | null | undefined; inventoryItemId: string }
): Promise<void> => {
  if (!reservationLocationAllowed(args.locationId, args.allowed)) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "Location not found for this partner"
    )
  }
  const inventoryService = container.resolve(Modules.INVENTORY) as any
  const [, count] = await inventoryService.listAndCountInventoryLevels(
    { inventory_item_id: args.inventoryItemId, location_id: args.locationId },
    { take: 1 }
  )
  if (!count) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "This inventory item is not stocked at that location"
    )
  }
}
