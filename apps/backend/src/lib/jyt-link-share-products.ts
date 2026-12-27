/**
 * #3090 — a DEDICATED store shares its products with JYT (store side).
 *
 * The seller decides. Nothing is shared until they switch on "share
 * products" in their JYT network settings (`jyt_network` module). When it is on, the store pushes its
 * published products to JYT over the signed link, and JYT shows them with a
 * link back to this store. When the seller switches it off, the store tells
 * JYT to remove them. No sharing means JYT sends no buyers (founder, 2026-12-27).
 *
 * A product can stay out with `metadata.jyt_share = false`.
 *
 * Runs inside the store's 10-minute link job. It pushes only when the set
 * changed, or every `REFRESH_HOURS` so JYT knows the store is still sharing
 * (JYT hides a store that has been silent for 3 days). Never throws into a
 * sale or a job.
 */
import { createHash } from "node:crypto"

import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { isLinkConfigured, linkRequest } from "./jyt-link"
import { networkSettings, saveNetworkSettings } from "./jyt-network"

export const REFRESH_HOURS = 12
const MAX_PRODUCTS = 500

type Price = { currency_code: string; amount: number }

/** PURE — the lowest price per currency across a product's variants. */
export function lowestPrices(variants: any[]): Price[] {
  const best = new Map<string, number>()
  for (const v of variants ?? []) {
    for (const p of v?.prices ?? []) {
      const cur = String(p?.currency_code ?? "").toLowerCase()
      const amt = Number(p?.amount)
      if (!cur || !Number.isFinite(amt)) continue
      if (!best.has(cur) || amt < best.get(cur)!) best.set(cur, amt)
    }
  }
  return [...best.entries()].map(([currency_code, amount]) => ({ currency_code, amount }))
}

/** PURE — one product as the store shares it, or null when it stays out. */
export function shareableProduct(p: any, storefrontUrl: string) {
  if (!p?.id || !p?.handle || !p?.title) return null
  if (p.status && p.status !== "published") return null
  if (p.metadata?.jyt_share === false) return null
  const base = storefrontUrl.replace(/\/+$/, "")
  const images = (p.images ?? []).map((i: any) => i?.url).filter(Boolean)
  return {
    product_ref: p.id,
    handle: p.handle,
    title: p.title,
    subtitle: p.subtitle ?? null,
    description: p.description ?? null,
    thumbnail: p.thumbnail ?? images[0] ?? null,
    images,
    url: `${base}/products/${encodeURIComponent(p.handle)}`,
    prices: lowestPrices(p.variants ?? []),
  }
}

/** PURE — should the store push now? */
export function needsPush(state: any, hash: string, now = new Date()): boolean {
  if (!state?.pushed_at || state.hash !== hash) return true
  const at = new Date(state.pushed_at).getTime()
  return !Number.isFinite(at) || now.getTime() - at >= REFRESH_HOURS * 3_600_000
}

const fingerprint = (products: unknown[]) =>
  createHash("sha256").update(JSON.stringify(products)).digest("hex").slice(0, 32)

/** The store's own shop address, where JYT's buyers land. */
export function storefrontUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  const v = String(env.JYT_LINK_STOREFRONT_URL ?? "").trim()
  return /^https:\/\//i.test(v) ? v : null
}

/**
 * The seller's own store: the one linked to the partner this instance speaks
 * for (`JYT_LINK_PARTNER_ID`). A box may hold more than one store row (the
 * default store Medusa makes, a test's fixtures); only the seller's channel
 * is what they sell. Falls back to the first store when no link exists.
 */
export async function sellerStore(container: MedusaContainer): Promise<any | null> {
  const partnerId = String(process.env.JYT_LINK_PARTNER_ID ?? "").trim()
  if (partnerId) {
    try {
      const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "partners",
        fields: ["id", "stores.id", "stores.default_sales_channel_id"],
        filters: { id: partnerId },
      })
      const store = ((data?.[0]?.stores ?? []) as any[]).find((s) => s?.default_sales_channel_id)
      if (store) return store
    } catch {
      // No partner↔store link on this box: use the only store.
    }
  }
  const storeModule: any = container.resolve(Modules.STORE)
  const [store] = await storeModule.listStores({}, { take: 1 })
  return store ?? null
}

/**
 * The store's published products in its default sales channel. A dedicated
 * store has one store; its default channel is what its shop sells.
 */
async function loadProducts(container: MedusaContainer, store: any) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const filters: any = { status: "published" }
  if (store?.default_sales_channel_id) {
    // Read the channel's products from the link itself: a filter on a linked
    // entity is not something query.graph applies across modules.
    const { data: links } = await query.graph({
      entity: "product_sales_channel",
      fields: ["product_id"],
      filters: { sales_channel_id: store.default_sales_channel_id },
      pagination: { skip: 0, take: 5000 },
    })
    const ids = [...new Set(((links ?? []) as any[]).map((l) => l.product_id).filter(Boolean))]
    if (!ids.length) return []
    filters.id = ids
  }
  const { data } = await query.graph({
    entity: "product",
    fields: [
      "id", "handle", "title", "subtitle", "description", "thumbnail", "status", "metadata",
      "images.url", "variants.prices.amount", "variants.prices.currency_code",
    ],
    filters,
    pagination: { skip: 0, take: MAX_PRODUCTS, order: { created_at: "DESC" } },
  })
  return (data ?? []) as any[]
}

export async function syncSharedProducts(
  container: MedusaContainer,
  request: typeof linkRequest = linkRequest,
  now = new Date()
) {
  if (!isLinkConfigured()) return { action: "none", reason: "no link" }
  const settings = await networkSettings(container)
  // The seller's choice lives in the JYT network switches (#3090).
  const state = { pushed_at: settings.shared_at, hash: settings.shared_hash }

  if (settings.share_products !== true) {
    // Switched off. Tell JYT once, then stay quiet.
    if (!settings.shared_at) return { action: "none", reason: "sharing off" }
    await request("/link/listings/withdraw", { body: {} })
    await saveNetworkSettings(container, settings.id, {
      shared_at: null,
      shared_hash: null,
      shared_count: null,
      withdrawn_at: now,
    })
    return { action: "withdrawn" }
  }

  const url = storefrontUrl()
  if (!url) return { action: "none", reason: "JYT_LINK_STOREFRONT_URL not set" }

  const products = (await loadProducts(container, await sellerStore(container)))
    .map((p) => shareableProduct(p, url))
    .filter(Boolean)
  const hash = fingerprint(products)
  if (!needsPush(state, hash, now)) return { action: "none", reason: "up to date" }

  const answer = await request<any>("/link/listings", { body: { products } })
  await saveNetworkSettings(container, settings.id, {
    shared_at: now,
    shared_hash: hash,
    shared_count: answer?.shared ?? products.length,
    withdrawn_at: null,
    last_error: null,
  })
  return { action: "pushed", ...answer }
}
