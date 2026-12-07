/**
 * The drop-ship maker directory: who a SELLER can have ship their products
 * straight to buyers.
 *
 * Listed by default, hideable (founder 2026-12-07). A maker appears when they
 * are an ACTIVE partner, have not hidden themselves (`partner.dropship_listed`),
 * and have a warehouse a courier can collect from: the same address line,
 * city, pincode and phone `ensurePoint` in lib/dropship.ts demands, so every
 * maker shown can actually be chosen.
 *
 * Each card shows (founder 2026-12-07):
 *   - where they ship from: city and state, never the street;
 *   - what they make: techniques/materials/product types from their capability
 *     samples, with a few sample photos;
 *   - their drop-ship record: parcels shipped for sellers and the average days
 *     from the buyer's order to courier pickup. Nothing yet reads "New".
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { resolvePartnerHomeLocationById } from "../api/partners/lib/partner-home-location"
import { PARTNER_CAPABILITY_MODULE } from "../modules/partner_capability"
import { attachCapabilityMedia } from "../workflows/partner/capability-media"
import { DROPSHIP_POINT_KEY } from "./dropship"

const MAX_TAGS = 6
const MAX_PHOTOS = 4

export type DropshipMakerRecord = {
  /** Parcels shipped for sellers (not canceled). */
  shipped: number
  /** Mean days from the buyer's order to courier pickup; null with no data. */
  avg_days_to_ship: number | null
}

export type DropshipMaker = {
  id: string
  name: string
  handle: string | null
  logo: string | null
  city: string | null
  state: string | null
  country_code: string | null
  tags: string[]
  photos: { id: string; url: string }[]
  record: DropshipMakerRecord
}

/** PURE — does this warehouse address let a courier collect? */
export function courierCanCollect(address: any): boolean {
  return !!(address?.address_1 && address?.city && address?.postal_code && address?.phone)
}

/** PURE — de-duplicated, readable tags from capability samples. */
export function makerTags(samples: any[], max = MAX_TAGS): string[] {
  const seen = new Map<string, string>()
  for (const s of samples || []) {
    for (const raw of [s?.technique, s?.material, s?.product_type]) {
      const v = String(raw ?? "").trim()
      if (!v) continue
      const key = v.toLowerCase()
      if (!seen.has(key)) seen.set(key, v)
    }
  }
  return Array.from(seen.values()).slice(0, max)
}

/** PURE — shipped count and mean order→pickup days. */
export function makerRecord(
  rows: Array<{ shipped_at?: string | Date | null; ordered_at?: string | Date | null; canceled_at?: unknown }>
): DropshipMakerRecord {
  const shipped = rows.filter((r) => r && !r.canceled_at && r.shipped_at)
  const spans = shipped
    .filter((r) => r.ordered_at)
    .map((r) => (new Date(r.shipped_at as any).getTime() - new Date(r.ordered_at as any).getTime()) / 86400000)
    .filter((d) => Number.isFinite(d) && d >= 0)
  const avg = spans.length ? Math.round((spans.reduce((a, b) => a + b, 0) / spans.length) * 10) / 10 : null
  return { shipped: shipped.length, avg_days_to_ship: avg }
}

/** PURE — free-text match on name, place and tags. */
export function matchesMakerQuery(maker: Pick<DropshipMaker, "name" | "city" | "state" | "tags">, q?: string) {
  const needle = String(q ?? "").trim().toLowerCase()
  if (!needle) return true
  const hay = [maker.name, maker.city, maker.state, ...(maker.tags || [])].filter(Boolean).join(" ").toLowerCase()
  return needle.split(/\s+/).every((w) => hay.includes(w))
}

/** Drop-ship record per maker: their drop-ship points' fulfilments. */
async function recordsFor(query: any, makerIds: string[]): Promise<Map<string, DropshipMakerRecord>> {
  const out = new Map<string, DropshipMakerRecord>()
  const wanted = new Set(makerIds)
  const { data: locations } = await query.graph({
    entity: "stock_location",
    fields: ["id", "metadata"],
    pagination: { take: 5000 },
  })
  const makerByPoint = new Map<string, string>()
  for (const l of locations || []) {
    const m = (l?.metadata as any)?.[DROPSHIP_POINT_KEY]
    if (m && wanted.has(String(m))) makerByPoint.set(l.id, String(m))
  }
  if (!makerByPoint.size) return out

  const { data: fulfillments } = await query.graph({
    entity: "fulfillment",
    fields: ["id", "location_id", "shipped_at", "canceled_at"],
    filters: { location_id: Array.from(makerByPoint.keys()) },
    pagination: { take: 5000 },
  })
  const shippedIds = (fulfillments || []).filter((f: any) => f?.shipped_at && !f?.canceled_at).map((f: any) => f.id)

  const orderedAt = new Map<string, string>()
  if (shippedIds.length) {
    const { data: links } = await query.graph({
      entity: "order_fulfillment",
      fields: ["order_id", "fulfillment_id"],
      filters: { fulfillment_id: shippedIds },
    })
    const orderIds = Array.from(new Set((links || []).map((l: any) => l.order_id).filter(Boolean)))
    if (orderIds.length) {
      const { data: orders } = await query.graph({
        entity: "order",
        fields: ["id", "created_at"],
        filters: { id: orderIds },
      })
      const created = new Map((orders || []).map((o: any) => [o.id, o.created_at]))
      for (const l of links || []) {
        const c = created.get(l.order_id)
        if (c) orderedAt.set(l.fulfillment_id, c as string)
      }
    }
  }

  const rowsByMaker = new Map<string, any[]>()
  for (const f of fulfillments || []) {
    const maker = makerByPoint.get(f.location_id)
    if (!maker) continue
    if (!rowsByMaker.has(maker)) rowsByMaker.set(maker, [])
    rowsByMaker.get(maker)!.push({ shipped_at: f.shipped_at, canceled_at: f.canceled_at, ordered_at: orderedAt.get(f.id) })
  }
  for (const [maker, rows] of rowsByMaker) out.set(maker, makerRecord(rows))
  return out
}

/**
 * Makers a seller can choose for drop-ship, never the seller themselves.
 * `includeIds` keeps a maker already chosen on a product even if they have
 * since hidden themselves, so the seller's screen still names them.
 */
export async function listDropshipMakers(
  scope: any,
  opts: { excludePartnerId?: string; q?: string; includeIds?: string[] } = {}
): Promise<DropshipMaker[]> {
  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
  const keep = new Set((opts.includeIds || []).filter(Boolean))

  const { data: partners } = await query.graph({
    entity: "partners",
    fields: ["id", "name", "handle", "logo", "status", "dropship_listed"],
    filters: { status: "active" },
  })
  const candidates = (partners || []).filter(
    (p: any) => p?.id && p.id !== opts.excludePartnerId && (p.dropship_listed !== false || keep.has(p.id))
  )
  if (!candidates.length) return []

  const homes = await Promise.all(
    candidates.map(async (p: any) => ({
      p,
      location_id: (await resolvePartnerHomeLocationById(scope, p.id).catch(() => ({ location_id: null }))).location_id,
    }))
  )
  const locationIds = homes.map((h) => h.location_id).filter(Boolean) as string[]
  if (!locationIds.length) return []
  const { data: locations } = await query.graph({
    entity: "stock_location",
    fields: ["id", "address.address_1", "address.city", "address.province", "address.postal_code", "address.phone", "address.country_code"],
    filters: { id: locationIds },
  })
  const addressOf = new Map((locations || []).map((l: any) => [l.id, l.address]))
  const usable = homes.filter((h) => h.location_id && courierCanCollect(addressOf.get(h.location_id)))
  if (!usable.length) return []

  const ids = usable.map((h) => h.p.id as string)
  const capability: any = scope.resolve(PARTNER_CAPABILITY_MODULE)
  const samples = await capability
    .listPartnerCapabilitySamples({ partner_id: ids }, { take: 2000, order: { created_at: "DESC" } })
    .catch(() => [])
  const samplesBy = new Map<string, any[]>()
  for (const s of samples || []) {
    if (!samplesBy.has(s.partner_id)) samplesBy.set(s.partner_id, [])
    samplesBy.get(s.partner_id)!.push(s)
  }
  const records = await recordsFor(query, ids)

  const makers: DropshipMaker[] = await Promise.all(
    usable.map(async ({ p, location_id }) => {
      const mine = samplesBy.get(p.id) || []
      const withMedia = await attachCapabilityMedia(scope, mine.slice(0, MAX_PHOTOS))
      const photos = withMedia.flatMap((s: any) => s.media || []).slice(0, MAX_PHOTOS)
      const a: any = addressOf.get(location_id!) || {}
      return {
        id: p.id,
        name: p.name,
        handle: p.handle ?? null,
        logo: p.logo ?? null,
        city: a.city ?? null,
        state: a.province ?? null,
        country_code: a.country_code ? String(a.country_code).toLowerCase() : null,
        tags: makerTags(mine),
        photos: photos.map((m: any) => ({ id: m.id, url: m.url })),
        record: records.get(p.id) ?? { shipped: 0, avg_days_to_ship: null },
      }
    })
  )

  return makers
    .filter((m) => matchesMakerQuery(m, opts.q))
    .sort((a, b) => b.record.shipped - a.record.shipped || a.name.localeCompare(b.name))
}
