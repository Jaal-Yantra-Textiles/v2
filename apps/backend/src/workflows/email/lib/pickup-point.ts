import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/**
 * In-person handover (pickup) context for customer emails.
 *
 * An order whose shipping option belongs to a `pickup` fulfillment set has no
 * courier and no tracking: the buyer gets it from us in person (the Melbourne
 * handover, Dharamshala in-store). Emails that say "we'll email you a tracking
 * link" or "your parcel was delivered" are wrong for it, so the senders ask
 * this first and switch copy.
 */
export type PickupPoint = {
  /** Location name, e.g. "Australia — In Person (Melbourne)". */
  name: string | null
  /** Human place for the copy: "Melbourne, VIC" / "Dharamshala, Himachal Pradesh". */
  place: string | null
  /** ISO-2, lower-case, of the pickup location ("in", "au"); null when unknown. */
  country_code?: string | null
}

/**
 * Was this really handed over in person at the pickup point?
 *
 * The shipping option alone is not enough. Order #5013 (2026-12-04) was
 * fulfilled on the Dharamshala "In Person Pickup" option because the order had
 * no shipping method, then sent by courier to Sweden — and marking it
 * delivered told the buyer it was "handed to you in person at Dharamshala".
 * A pickup point cannot hand anything over in another country, so when both
 * countries are known and differ it is a parcel, not a handover. Unknown on
 * either side keeps the pickup reading (no regression for real pickups).
 */
export const isLocalHandover = (
  pickup: PickupPoint | null,
  address: { country_code?: string | null } | null | undefined
): boolean => {
  if (!pickup) return false
  const at = String(pickup.country_code ?? "").trim().toLowerCase()
  const to = String(address?.country_code ?? "").trim().toLowerCase()
  if (!at || !to) return true
  return at === to
}

/** "Melbourne, VIC" from a stock-location address; null when there is no city. */
export const pickupPlace = (address: any): string | null => {
  const city = String(address?.city ?? "").trim()
  if (!city) return null
  const region = String(address?.province ?? "").trim()
  return region ? `${city}, ${region}` : city
}

/**
 * The pickup point behind any of these shipping options, or null when none is
 * a pickup. Never throws: an email must not fail because this lookup did.
 */
export async function resolvePickupPoint(
  container: any,
  shippingOptionIds: Array<string | null | undefined>
): Promise<PickupPoint | null> {
  const ids = Array.from(new Set(shippingOptionIds.filter(Boolean))) as string[]
  if (!ids.length) return null
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: options } = await query.graph({
      entity: "shipping_option",
      fields: [
        "id",
        "service_zone.fulfillment_set.type",
        // Link alias fulfillment_set -> stock location (link-modules
        // fulfillment-set-location: `location` = locations_link.location).
        "service_zone.fulfillment_set.location.name",
        "service_zone.fulfillment_set.location.address.city",
        "service_zone.fulfillment_set.location.address.province",
        "service_zone.fulfillment_set.location.address.country_code",
      ],
      filters: { id: ids },
    })
    const set = (options || [])
      .map((o: any) => o?.service_zone?.fulfillment_set)
      .find((s: any) => s?.type === "pickup")
    if (!set) return null
    const loc = Array.isArray(set.location) ? set.location[0] : set.location
    const name: string | null = loc?.name ? String(loc.name) : null
    const place = pickupPlace(loc?.address)
    const country = String(loc?.address?.country_code ?? "").trim().toLowerCase()
    return { name, place, country_code: country || null }
  } catch {
    return null
  }
}
