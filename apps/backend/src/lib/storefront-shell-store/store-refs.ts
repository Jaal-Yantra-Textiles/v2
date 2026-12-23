/**
 * What a partner's store really has (#3033): its products, the collections it
 * may show, and its images. These lists are what the read tools return AND
 * what a change is held to: an operation that adds an image, product or
 * collection from anywhere else is refused.
 *
 * Everything is scoped to the partner's own store and sales channel. Nothing
 * here is taken from the request.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { MEDIA_MODULE } from "../../modules/media"
import type { KnownStoreRefs } from "../storefront-shell"

export const PARTNER_STORE_MEDIA_PURPOSE = "partner_store_media"

export const storeMediaFolderSlug = (partnerId: string): string =>
  `partner-store-media-${String(partnerId).trim()}`

/** Folders a partner's images are read from: the store's own, and their capability samples. */
export const partnerMediaFolderSlugs = (partnerId: string): string[] => [
  storeMediaFolderSlug(partnerId),
  `partner-capabilities-${String(partnerId).trim()}`,
]

export type StoreProduct = {
  handle: string
  title: string
  status: string
  thumbnail: string | null
  images: string[]
  collection_handle: string | null
}

export type StoreCollection = { handle: string; title: string; product_count: number }

export type StoreMedia = {
  url: string
  name: string | null
  alt: string | null
  width: number | null
  height: number | null
  /** "library" = uploaded to the store's media; "product" = a product's own image. */
  source: "library" | "product"
  product_handle?: string
}

const MAX_ROWS = 5000

export async function readStoreCatalogue(
  container: MedusaContainer,
  partnerId: string
): Promise<{ sales_channel_id: string | null; products: StoreProduct[]; collections: StoreCollection[] }> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: partners } = await query.graph({
    entity: "partners",
    fields: [
      "id",
      "stores.id",
      "stores.default_sales_channel_id",
      "stores.product_collections.id",
      "stores.product_collections.handle",
      "stores.product_collections.title",
    ],
    filters: { id: partnerId },
  })
  // The same store the storefront resolves for this partner (resolve-key.ts).
  const store = partners?.[0]?.stores?.[0]
  const salesChannelId: string | null = store?.default_sales_channel_id ?? null
  if (!salesChannelId) return { sales_channel_id: null, products: [], collections: [] }

  const { data: links } = await query.graph({
    entity: "product_sales_channel",
    fields: ["product_id"],
    filters: { sales_channel_id: salesChannelId },
    pagination: { skip: 0, take: MAX_ROWS },
  })
  const productIds = [...new Set((links ?? []).map((l: any) => l.product_id).filter(Boolean))]

  const { data: rows } = productIds.length
    ? await query.graph({
        entity: "product",
        fields: [
          "id",
          "handle",
          "title",
          "status",
          "thumbnail",
          "images.url",
          "collection.id",
          "collection.handle",
          "collection.title",
        ],
        filters: { id: productIds },
        pagination: { skip: 0, take: MAX_ROWS },
      })
    : { data: [] as any[] }

  // Only what the shop can show: a draft product is not a thing to feature.
  const published = (rows ?? []).filter((p: any) => p.status === "published" && p.handle)
  const products: StoreProduct[] = published.map((p: any) => ({
    handle: p.handle,
    title: p.title,
    status: p.status,
    thumbnail: p.thumbnail ?? null,
    images: (p.images ?? []).map((i: any) => i?.url).filter(Boolean),
    collection_handle: p.collection?.handle ?? null,
  }))

  const counts = new Map<string, number>()
  const fromProducts = new Map<string, StoreCollection>()
  for (const p of published) {
    const handle = p.collection?.handle
    if (!handle) continue
    counts.set(handle, (counts.get(handle) ?? 0) + 1)
    fromProducts.set(handle, { handle, title: p.collection.title, product_count: 0 })
  }
  // Same rule as GET /store/collections: the store's linked collections when
  // it has any, else the collections of the products in its sales channel.
  const linked: any[] = (store?.product_collections ?? []).filter((c: any) => c?.handle)
  const base: StoreCollection[] = linked.length
    ? linked.map((c: any) => ({ handle: c.handle, title: c.title, product_count: 0 }))
    : [...fromProducts.values()]
  const collections = base.map((c) => ({ ...c, product_count: counts.get(c.handle) ?? 0 }))

  return { sales_channel_id: salesChannelId, products, collections }
}

export async function readStoreMedia(
  container: MedusaContainer,
  partnerId: string,
  products: StoreProduct[]
): Promise<StoreMedia[]> {
  const mediaService: any = container.resolve(MEDIA_MODULE)
  const folders = await mediaService.listFolders({ slug: partnerMediaFolderSlugs(partnerId) }, { take: 10 })
  // The slug is only a name; the folder must also say it is this partner's.
  const own = (folders ?? []).filter((f: any) => f?.metadata?.partner_id === partnerId)
  const files: any[] = own.length
    ? await mediaService.listMediaFiles(
        { folder_id: own.map((f: any) => f.id), file_type: "image" },
        { take: MAX_ROWS, order: { created_at: "DESC" } }
      )
    : []

  const seen = new Set<string>()
  const media: StoreMedia[] = []
  const push = (item: StoreMedia) => {
    if (!item.url || seen.has(item.url)) return
    seen.add(item.url)
    media.push(item)
  }
  for (const f of files) {
    push({
      url: f.file_path,
      name: f.title ?? f.original_name ?? f.file_name ?? null,
      alt: f.alt_text ?? null,
      width: f.width ?? null,
      height: f.height ?? null,
      source: "library",
    })
  }
  for (const p of products) {
    for (const url of [p.thumbnail, ...p.images]) {
      if (url) push({ url, name: p.title, alt: null, width: null, height: null, source: "product", product_handle: p.handle })
    }
  }
  return media
}

export type StoreRefs = {
  products: StoreProduct[]
  collections: StoreCollection[]
  media: StoreMedia[]
  known: Required<KnownStoreRefs>
}

/** All three lists, and the form `nextVersion` checks a change against. */
export async function readStoreRefs(container: MedusaContainer, partnerId: string): Promise<StoreRefs> {
  const { products, collections } = await readStoreCatalogue(container, partnerId)
  const media = await readStoreMedia(container, partnerId, products)
  return {
    products,
    collections,
    media,
    known: {
      media: media.map((m) => m.url),
      products: products.map((p) => p.handle),
      collections: collections.map((c) => c.handle),
    },
  }
}

/** The partner's own store media folder, made on first use. */
export async function ensureStoreMediaFolder(
  container: MedusaContainer,
  partner: { id: string; name?: string | null }
): Promise<string> {
  const mediaService: any = container.resolve(MEDIA_MODULE)
  const slug = storeMediaFolderSlug(partner.id)
  const existing = await mediaService.listFolders({ slug })
  if (existing?.length) return existing[0].id
  try {
    const folder = await mediaService.createFolders({
      name: partner.name ? `Store media — ${partner.name}` : "Store media",
      slug,
      description: "Images this partner uploaded for their own storefront (logo, banners, page pictures).",
      path: `/${slug}`,
      level: 0,
      is_public: true,
      metadata: { partner_id: partner.id, purpose: PARTNER_STORE_MEDIA_PURPOSE },
    })
    return folder.id
  } catch (e) {
    const retry = await mediaService.listFolders({ slug })
    if (retry?.length) return retry[0].id
    throw e
  }
}
