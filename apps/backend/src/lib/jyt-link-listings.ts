/**
 * #3090 — products a DEDICATED store shares with JYT (JYT side).
 *
 * Founder, 2026-12-27: the sale happens on the dedicated store, and the store
 * reports it back. JYT never relies on holding the store's keys. The store
 * asks for nothing and grants permission instead: when the seller switches
 * sharing on, the store pushes its products over the signed link, and JYT
 * shows them on its own pages with a link to the store.
 *
 * "No sharing, no referrals": a store that withdraws, or stops pushing for
 * `LISTING_STALE_DAYS`, drops off JYT's pages by itself.
 *
 * Every write is scoped to the CALLER's partner id (from its link token), so
 * a store can only ever touch its own listings.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { JYT_LINK_MODULE } from "../modules/jyt_link"
import { dedicatedInstanceFor } from "./instance-pass"

/** A store that has not pushed for this long is hidden from JYT's pages. */
export const LISTING_STALE_DAYS = 3
/** Most products one push may carry. */
export const MAX_LISTINGS_PER_PUSH = 500

export type SharedProductInput = {
  product_ref: string
  handle: string
  title: string
  subtitle?: string | null
  description?: string | null
  thumbnail?: string | null
  images?: string[] | null
  url: string
  prices?: Array<{ currency_code: string; amount: number }> | null
}

const httpsUrl = (v: unknown): string | null => {
  if (typeof v !== "string") return null
  try {
    const u = new URL(v.trim())
    return u.protocol === "https:" ? u.toString() : null
  } catch {
    return null
  }
}

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null
  const t = v.trim()
  return t ? t.slice(0, max) : null
}

/**
 * PURE — one pushed product as JYT stores it, or null when it is unusable.
 * The store is a remote party: every field is checked and trimmed here, and
 * only https links are kept (they end up as links on JYT's pages).
 */
export function cleanSharedProduct(
  p: any,
  storeHosts: string[]
): Omit<SharedProductInput, "url"> & { url: string } | null {
  const product_ref = text(p?.product_ref, 100)
  const handle = text(p?.handle, 200)
  const title = text(p?.title, 300)
  const url = httpsUrl(p?.url)
  if (!product_ref || !handle || !title || !url) return null
  // The link must land on the seller's OWN store, as JYT registered it: a
  // store cannot point JYT's pages at any other site.
  if (!storeHosts.includes(new URL(url).hostname.toLowerCase())) return null
  const images = Array.isArray(p?.images)
    ? (p.images as unknown[]).map(httpsUrl).filter((u): u is string => !!u).slice(0, 12)
    : null
  const prices = Array.isArray(p?.prices)
    ? (p.prices as any[])
        .map((x) => ({
          currency_code: String(x?.currency_code ?? "").trim().toLowerCase(),
          amount: Number(x?.amount),
        }))
        .filter((x) => /^[a-z]{3}$/.test(x.currency_code) && Number.isFinite(x.amount) && x.amount >= 0)
        .slice(0, 30)
    : null
  return {
    product_ref,
    handle,
    title,
    subtitle: text(p?.subtitle, 300),
    description: text(p?.description, 5000),
    thumbnail: httpsUrl(p?.thumbnail),
    images: images?.length ? images : null,
    url,
    prices: prices?.length ? prices : null,
  }
}

/** PURE — the store's own hosts from JYT's registry entry, lower-cased, no port. */
export function registeredStoreHosts(entry: { storefront_hosts?: string[] } | null): string[] {
  return (entry?.storefront_hosts ?? [])
    .map((h) => String(h ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/:].*$/, ""))
    .filter(Boolean)
}

/**
 * The store's full set of shared products. Products JYT has that are not in
 * the set are removed (the seller stopped sharing them). Safe to repeat.
 */
export async function replaceListings(
  container: MedusaContainer,
  partnerId: string,
  input: { products: unknown[]; now?: Date }
) {
  const raw = Array.isArray(input.products) ? input.products : []
  if (raw.length > MAX_LISTINGS_PER_PUSH) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Send at most ${MAX_LISTINGS_PER_PUSH} products in one push.`
    )
  }
  const storeHosts = registeredStoreHosts(dedicatedInstanceFor(partnerId))
  if (!storeHosts.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "JYT has no store address registered for this seller yet, so it cannot link to the store. Ask JYT to add it."
    )
  }
  const now = input.now ?? new Date()
  const byRef = new Map<string, ReturnType<typeof cleanSharedProduct> & {}>()
  let skipped = 0
  for (const p of raw) {
    const c = cleanSharedProduct(p, storeHosts)
    if (!c) {
      skipped++
      continue
    }
    byRef.set(c.product_ref, c)
  }

  const svc: any = container.resolve(JYT_LINK_MODULE)
  const existing: any[] = await svc.listLinkListings({ partner_id: partnerId }, { take: 5000 })
  const existingByRef = new Map(existing.map((r) => [r.product_ref, r]))

  const toCreate: any[] = []
  const toUpdate: any[] = []
  for (const [ref, c] of byRef) {
    const row = existingByRef.get(ref)
    if (row) toUpdate.push({ id: row.id, ...c, synced_at: now })
    else toCreate.push({ partner_id: partnerId, ...c, synced_at: now })
  }
  const toDelete = existing.filter((r) => !byRef.has(r.product_ref)).map((r) => r.id)

  if (toCreate.length) await svc.createLinkListings(toCreate)
  if (toUpdate.length) await svc.updateLinkListings(toUpdate)
  if (toDelete.length) await svc.deleteLinkListings(toDelete)

  return {
    shared: byRef.size,
    created: toCreate.length,
    updated: toUpdate.length,
    removed: toDelete.length,
    skipped,
  }
}

/** The seller stopped sharing: every listing goes. Safe to repeat. */
export async function withdrawListings(container: MedusaContainer, partnerId: string) {
  const svc: any = container.resolve(JYT_LINK_MODULE)
  const rows: any[] = await svc.listLinkListings({ partner_id: partnerId }, { take: 5000, select: ["id"] })
  if (rows.length) await svc.deleteLinkListings(rows.map((r) => r.id))
  return { removed: rows.length }
}

/** PURE — is a listing fresh enough to show? */
export function isListingLive(row: { synced_at?: Date | string | null }, now = new Date()): boolean {
  if (!row?.synced_at) return false
  const at = new Date(row.synced_at).getTime()
  return Number.isFinite(at) && now.getTime() - at <= LISTING_STALE_DAYS * 86_400_000
}

const view = (r: any, now: Date) => ({
  id: r.id,
  partner_id: r.partner_id,
  product_ref: r.product_ref,
  handle: r.handle,
  title: r.title,
  subtitle: r.subtitle ?? null,
  thumbnail: r.thumbnail ?? null,
  images: r.images ?? [],
  url: r.url,
  prices: r.prices ?? [],
  synced_at: r.synced_at,
  /** Shown on JYT's pages: false once the store has gone quiet. */
  live: isListingLive(r, now),
})

/** A seller's shared products (staff view: stale ones included, marked). */
export async function listListings(
  container: MedusaContainer,
  partnerId: string,
  opts: { liveOnly?: boolean; now?: Date } = {}
) {
  const now = opts.now ?? new Date()
  const svc: any = container.resolve(JYT_LINK_MODULE)
  const rows: any[] = await svc.listLinkListings(
    { partner_id: partnerId },
    { take: 5000, order: { title: "ASC" } }
  )
  const listings = rows.map((r) => view(r, now)).filter((l) => !opts.liveOnly || l.live)
  return {
    listings,
    count: listings.length,
    live: listings.filter((l) => l.live).length,
    last_synced_at:
      rows.reduce<Date | null>((max, r) => {
        const t = r.synced_at ? new Date(r.synced_at) : null
        return t && (!max || t > max) ? t : max
      }, null) ?? null,
  }
}
