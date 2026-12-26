import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { createProductTagsWorkflow, deleteProductTagsWorkflow } from "@medusajs/medusa/core-flows"

import { listStoreProductIds } from "./partner-promotions"

/**
 * Product tags as a partner sees them.
 *
 * Core tags are global: one row per value, shared by every store. A partner's
 * tags are the ones linked to their store (`src/links/store-product-tag-link.ts`)
 * plus the ones already on their own products, so tags they used before the
 * link existed stay visible. Never the platform-wide list.
 */

type StoreLike = { id: string; default_sales_channel_id?: string | null }

export const TAG_LIST_DEFAULT_LIMIT = 50
export const TAG_LIST_MAX_LIMIT = 200
const TAG_ORDER_FIELDS = ["value", "created_at", "updated_at"]

/** PURE — the union of both sources, without blanks or repeats. */
export const unionTagIds = (
  linked: Array<string | null | undefined>,
  onProducts: Array<string | null | undefined>
): string[] => [...new Set([...linked, ...onProducts].filter(Boolean) as string[])]

const toInt = (raw: unknown, fallback: number): number => {
  const n = Number.parseInt(String(Array.isArray(raw) ? raw[0] : raw ?? ""), 10)
  return Number.isFinite(n) && n >= 0 ? n : fallback
}

/** PURE — `q`, `limit`, `offset`, `order` from a query string, with safe bounds. */
export function parseTagListParams(raw: Record<string, unknown> | null | undefined): {
  q?: string
  limit: number
  offset: number
  order: Record<string, "ASC" | "DESC">
} {
  const q = typeof raw?.q === "string" ? raw.q.trim() : ""
  const limit = Math.min(Math.max(toInt(raw?.limit, TAG_LIST_DEFAULT_LIMIT), 1), TAG_LIST_MAX_LIMIT)
  const offset = toInt(raw?.offset, 0)

  const rawOrder = typeof raw?.order === "string" ? raw.order.trim() : ""
  const desc = rawOrder.startsWith("-")
  const field = rawOrder.replace(/^[-+]/, "")
  const order: Record<string, "ASC" | "DESC"> = TAG_ORDER_FIELDS.includes(field)
    ? { [field]: desc ? "DESC" : "ASC" }
    : { value: "ASC" }

  return { ...(q ? { q } : {}), limit, offset, order }
}

/** Ids of every tag this store may see. */
export async function listStoreTagIds(container: MedusaContainer, store: StoreLike): Promise<string[]> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

  const { data: storeRows } = await query.graph({
    entity: "stores",
    fields: ["id", "product_tags.id"],
    filters: { id: store.id },
  })
  const linked = (((storeRows?.[0] as any)?.product_tags || []) as any[]).map((t) => t?.id)

  let onProducts: string[] = []
  const productIds = store.default_sales_channel_id
    ? [...(await listStoreProductIds(container, store.default_sales_channel_id))]
    : []
  if (productIds.length) {
    const { data: products } = await query.graph({
      entity: "product",
      fields: ["id", "tags.id"],
      filters: { id: productIds },
    })
    onProducts = ((products || []) as any[]).flatMap((p) => ((p?.tags || []) as any[]).map((t) => t?.id))
  }

  return unionTagIds(linked, onProducts)
}

/** One page of the store's tags. */
export async function listStoreTags(
  container: MedusaContainer,
  store: StoreLike,
  rawParams: Record<string, unknown> | null | undefined
): Promise<{ product_tags: any[]; count: number; limit: number; offset: number }> {
  const { q, limit, offset, order } = parseTagListParams(rawParams)
  const ids = await listStoreTagIds(container, store)
  // 🔴 An empty id list must end here: passed on as a filter it would not
  // narrow the read at all.
  if (!ids.length) {
    return { product_tags: [], count: 0, limit, offset }
  }

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data, metadata } = await query.graph({
    entity: "product_tag",
    fields: ["*"],
    filters: { id: ids, ...(q ? { q } : {}) },
    pagination: { skip: offset, take: limit, order },
  })
  const product_tags = (data || []) as any[]
  return { product_tags, count: metadata?.count ?? product_tags.length, limit, offset }
}

const findTagByValue = async (container: MedusaContainer, value: string): Promise<any | null> => {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product_tag",
    fields: ["*"],
    filters: { value },
  })
  return ((data || []) as any[]).find((t) => t?.value === value) || null
}

/**
 * Give the store a tag with this value. A tag value exists once on the
 * platform, so an existing tag is linked rather than duplicated; a new one is
 * created, then linked, and removed again if the link cannot be written (a tag
 * linked to no store would be invisible to the partner who just made it).
 */
export async function addTagToStore(
  container: MedusaContainer,
  store: StoreLike,
  rawValue: string
): Promise<any> {
  const value = String(rawValue ?? "").trim()
  if (!value) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "A tag needs some text.")
  }

  let tag = await findTagByValue(container, value)
  let created = false
  if (!tag) {
    try {
      const { result } = await createProductTagsWorkflow(container).run({
        input: { product_tags: [{ value }] },
      })
      tag = (result as any[])[0]
      created = true
    } catch (e) {
      // Someone made the same tag in the meantime — use theirs.
      tag = await findTagByValue(container, value)
      if (!tag) throw e
    }
  }

  if (!created) {
    const already = await listLinkedTagIds(container, store.id)
    if (already.includes(tag.id)) return tag
  }

  const link: any = container.resolve(ContainerRegistrationKeys.LINK)
  try {
    await link.create({
      [Modules.STORE]: { store_id: store.id },
      [Modules.PRODUCT]: { product_tag_id: tag.id },
    })
  } catch (e) {
    if (created) {
      await deleteProductTagsWorkflow(container).run({ input: { ids: [tag.id] } })
    }
    throw e
  }

  return tag
}

async function listLinkedTagIds(container: MedusaContainer, storeId: string): Promise<string[]> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "stores",
    fields: ["id", "product_tags.id"],
    filters: { id: storeId },
  })
  return (((data?.[0] as any)?.product_tags || []) as any[]).map((t) => t?.id).filter(Boolean)
}
