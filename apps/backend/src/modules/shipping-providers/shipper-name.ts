import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import partnerStockLocationLink from "../../links/partner-stock-location"

/**
 * #2949 — who is sending the goods, when they leave a partner's own place.
 *
 * Delhivery B2B takes the ship-from inline with a `shipper` name, so a partner
 * can be the shipper on a booking made on our account. The ship-from address
 * only carries the location's company or its handle (`warehouse-<last8>`),
 * which is not always the partner's business name. This reads the owner off
 * the partner -> stock location link instead.
 *
 * Best-effort, and it never guesses:
 *  - a location no partner is linked to (ours) -> undefined;
 *  - a location linked to more than one partner -> undefined;
 *  - a read that fails -> undefined.
 * In each case the booking keeps the ship-from's own name, as before.
 */
export async function resolvePartnerShipperName(
  container: MedusaContainer,
  locationId?: string | null
): Promise<string | undefined> {
  if (!locationId) return undefined
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: links } = await query.graph({
      entity: (partnerStockLocationLink as any).entryPoint,
      fields: ["partner_id", "stock_location_id"],
      filters: { stock_location_id: locationId },
    })
    const partnerId = soleOwnerId(links)
    if (!partnerId) return undefined
    const { data: partners } = await query.graph({
      entity: "partners",
      fields: ["id", "name"],
      filters: { id: partnerId },
    })
    const name = String(partners?.[0]?.name ?? "").trim()
    return name || undefined
  } catch {
    return undefined
  }
}

/** PURE: the one partner a location belongs to, or undefined when none or several. */
export function soleOwnerId(
  links: Array<{ partner_id?: string | null } | null> | null | undefined
): string | undefined {
  const ids = Array.from(
    new Set((links ?? []).map((l) => String(l?.partner_id ?? "").trim()).filter(Boolean))
  )
  return ids.length === 1 ? ids[0] : undefined
}
