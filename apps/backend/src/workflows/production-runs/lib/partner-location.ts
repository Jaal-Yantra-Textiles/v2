import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/**
 * Where a partner's goods live — one implementation, two callers.
 *
 * 🔴 This logic existed TWICE, and the copy is the story.
 *
 * `resolvePartnerLocationStep` (banking finished goods at completion) and
 * `resolveRunGoodsLocation` (picking a goods-transfer's origin) each walked
 * `partner → stores[0] → default_sales_channel_id → sales_channels →
 * stock_locations[0]` independently. Both failed to `undefined` at every hop
 * with no log. Measured on prod 2026-09-14: **17 of 30 partners have no store**,
 * so both answered nothing for all of them — completion banked goods nowhere,
 * and a transfer could not say where the goods were coming from.
 *
 * Fixing one copy and not the other would have left the two disagreeing about
 * the same physical warehouse, which is worse than both being wrong in the same
 * way. So the resolution lives here and both call it. #2053
 */

/** Why a partner's location could not be resolved — names the hop that broke. */
export type PartnerLocationFailure =
  | "no_partner"
  | "no_link_and_no_store"
  | "store_has_no_sales_channel"
  | "sales_channel_has_no_location"
  | "ambiguous_linked_locations"

export type ResolvePartnerLocationResult = {
  location_id?: string
  /**
   * "link" when the typed partner→location link answered, "store_chain" for the
   * legacy walk, "store_default" when either gave several places and the
   * partner's store names one of them as its default.
   */
  source?: "link" | "store_chain" | "store_default"
  reason?: PartnerLocationFailure
  /** Every location the typed link returned — populated when the answer is ambiguous. */
  candidate_location_ids?: string[]
}

/**
 * #2818 — a partner may hold extra addresses that goods are only COLLECTED
 * from (Bhagalpur SHG's second weaving site, where a courier picks up). Such a
 * location carries `metadata.partner_location_role = "pickup"` and is never
 * where finished goods are banked, so it does not make the partner's home
 * location ambiguous.
 */
export const PARTNER_LOCATION_ROLE_KEY = "partner_location_role"
export const PICKUP_ONLY_ROLE = "pickup"

/** PURE: whether a location is a pickup-only address (never a banking warehouse). */
export function isPickupOnlyLocation(
  location: { metadata?: Record<string, unknown> | null } | null | undefined
): boolean {
  return (location?.metadata as any)?.[PARTNER_LOCATION_ROLE_KEY] === PICKUP_ONLY_ROLE
}

/** PURE: a partner's linked locations minus pickup-only addresses. */
export function homeLocationCandidates<T extends { metadata?: Record<string, unknown> | null } | null>(
  locations: T[] | null | undefined
): T[] {
  return (locations ?? []).filter((l) => !!l && !isPickupOnlyLocation(l))
}

/**
 * PURE: the one warehouse a partner banks goods at.
 *
 * Exactly one → that one. None → null. **More than one → null**, deliberately:
 * a partner with two warehouses has a real question attached ("which one?") and
 * `[0]` answers it with whichever row the database happened to return first.
 * That is the same selector shape that made `stores[0]` denominate 13 tenants in
 * the wrong currency (#2051); it must not be reintroduced for physical stock,
 * where the cost of being wrong is goods banked in a city they are not in.
 */
export function pickPartnerLocation(
  locations: Array<{ id?: string | null } | null> | null | undefined
): { id: string } | null {
  const ids = (locations ?? [])
    .map((l) => l?.id)
    .filter((id): id is string => !!id)
  const unique = Array.from(new Set(ids))
  return unique.length === 1 ? { id: unique[0] } : null
}

/**
 * PURE: which of several places is the partner's, when their own store says so.
 *
 * `store.default_location_id` is what the partner's inventory screen already
 * treats as their home (`resolvePartnerHomeLocation`). It is a stated choice,
 * not a guess, so it settles a tie. It only settles one: a default that is not
 * among the candidates, or two stores naming different places, answers nothing.
 */
export function defaultAmong(
  candidateIds: string[],
  stores: Array<{ default_location_id?: string | null } | null> | null | undefined
): string | null {
  const stated = new Set(
    (stores ?? []).map((s) => s?.default_location_id).filter((id): id is string => !!id && candidateIds.includes(id))
  )
  return stated.size === 1 ? [...stated][0] : null
}

/**
 * Resolve where a partner's finished goods are banked.
 *
 * Asks the typed `partner → stock_location` link first; the legacy
 * store→channel walk remains as the fallback for partners wired the old way.
 * Every hop that fails says so, both in the returned `reason` and in the log —
 * silence at every hop is what let this go unnoticed for months.
 *
 * See `links/partner-stock-location.ts`.
 */
export async function resolvePartnerLocation(
  container: any,
  partnerId: string | null | undefined
): Promise<ResolvePartnerLocationResult> {
  if (!partnerId) return { reason: "no_partner" }

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const log: any = container.resolve(ContainerRegistrationKeys.LOGGER)

  // 1. The typed link — the partner states its warehouse directly.
  let linkedLocations: Array<{ id?: string | null; metadata?: Record<string, unknown> | null }> = []
  try {
    const { data: linked } = await query.graph({
      entity: "partners",
      fields: ["stock_locations.id", "stock_locations.metadata"],
      filters: { id: partnerId },
    })
    // Pickup-only addresses never hold banked goods (#2818).
    linkedLocations = homeLocationCandidates<any>(linked?.[0]?.stock_locations || [])
  } catch {
    // The link may not be migrated yet in an older environment. Fall through to
    // the legacy chain rather than failing the caller outright.
    linkedLocations = []
  }

  const linkedPick = pickPartnerLocation(linkedLocations)
  if (linkedPick) {
    return { location_id: linkedPick.id, source: "link" }
  }

  const { data: partners } = await query.graph({
    entity: "partners",
    fields: ["stores.default_sales_channel_id", "stores.default_location_id"],
    filters: { id: partnerId },
  })
  const stores = partners?.[0]?.stores || []

  if (linkedLocations.length > 1) {
    const ids = linkedLocations.map((l) => l?.id).filter(Boolean) as string[]
    const stated = defaultAmong(ids, stores)
    if (stated) return { location_id: stated, source: "store_default" }
    log?.error(
      `[resolve-partner-location] partner ${partnerId} is linked to ${ids.length} stock locations ` +
        `(${ids.join(", ")}) — refusing to guess which one holds the goods. ` +
        `Unlink all but one, or pass an explicit location.`
    )
    return { reason: "ambiguous_linked_locations", candidate_location_ids: ids }
  }

  // 2. Legacy chain, for partners wired before the link existed.
  if (!stores.length) {
    log?.error(
      `[resolve-partner-location] partner ${partnerId}: no linked stock location AND no store. ` +
        `Nowhere to bank finished goods. Link a stock location to this partner ` +
        `(maintenance job: backfill-partner-stock-locations).`
    )
    return { reason: "no_link_and_no_store" }
  }

  const scId = stores[0]?.default_sales_channel_id
  if (!scId) {
    log?.error(
      `[resolve-partner-location] partner ${partnerId}: store has no default sales channel. ` +
        `Link a stock location to the partner directly instead.`
    )
    return { reason: "store_has_no_sales_channel" }
  }

  const { data: channels } = await query.graph({
    entity: "sales_channels",
    fields: ["stock_locations.id", "stock_locations.metadata"],
    filters: { id: scId },
  })

  const reached = homeLocationCandidates<any>(channels?.[0]?.stock_locations || [])
  const chainPick = pickPartnerLocation(reached)
  if (!chainPick) {
    // A sales channel is often tied to JYT's own warehouse as well as the
    // partner's, so it reaches several places. The store's default says which.
    const ids = Array.from(new Set(reached.map((l) => l?.id).filter(Boolean))) as string[]
    const stated = defaultAmong(ids, stores)
    if (stated) return { location_id: stated, source: "store_default" }
    log?.error(
      `[resolve-partner-location] partner ${partnerId}: sales channel ${scId} resolves to ` +
        `no single stock location. Link a stock location to the partner directly.`
    )
    return { reason: "sales_channel_has_no_location" }
  }

  return { location_id: chainPick.id, source: "store_chain" }
}
