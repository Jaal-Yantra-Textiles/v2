import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import partnerProductLink from "../../../../links/partner-product"
import { fetchChannelProductLinks } from "../../../../workflows/partner/list-store-products"

/**
 * A partner's whole catalogue: the products of EVERY store they have, not one
 * store. Backs `GET /partners/products` and `GET /partners/products/:id`
 * (the partner MCP `list_products` / `get_product` tools).
 *
 * Scope rule, the same one the store routes use: a product is the partner's
 * when it is sold in the default sales channel of one of their stores.
 */

type PartnerStoreRow = {
  id: string
  default_sales_channel_id?: string | null
  default_location_id?: string | null
}

/**
 * Stock levels are narrowed to one warehouse. With no warehouse to narrow to,
 * show none: "every location" would include other people's.
 */
export const NO_LOCATION = "__no_location__"

export const listPartnerStores = async (
  container: MedusaContainer,
  partnerId: string
): Promise<PartnerStoreRow[]> => {
  const query = container.resolve(ContainerRegistrationKeys.QUERY) as any
  const { data } = await query.graph({
    entity: "partners",
    fields: [
      "id",
      "stores.id",
      "stores.default_sales_channel_id",
      "stores.default_location_id",
    ],
    filters: { id: partnerId },
  })
  return ((data?.[0]?.stores || []) as PartnerStoreRow[]).filter(Boolean)
}

/**
 * Free-text match on what a partner would type to find a product. Only fields
 * the list rows actually carry: variant SKU is not one of them.
 */
export const productMatchesQuery = (product: any, q: string): boolean => {
  const needle = q.trim().toLowerCase()
  if (!needle) return true
  const haystack = [
    product?.title,
    product?.subtitle,
    product?.handle,
    product?.description,
    ...((product?.variants || []) as any[]).map((v) => v?.title),
  ]
  return haystack.some(
    (value) => typeof value === "string" && value.toLowerCase().includes(needle)
  )
}

export type ListPartnerProductsInput = {
  q?: string
  limit: number
  offset: number
}

export const listPartnerProducts = async (
  container: MedusaContainer,
  partnerId: string,
  { q, limit, offset }: ListPartnerProductsInput
) => {
  const query = container.resolve(ContainerRegistrationKeys.QUERY) as any
  const stores = await listPartnerStores(container, partnerId)
  const channelIds = [
    ...new Set(
      stores
        .map((s) => s.default_sales_channel_id)
        .filter((id): id is string => !!id)
    ),
  ]

  const links = await fetchChannelProductLinks(query, channelIds)

  // A product sold in two of the partner's stores is still one product.
  const byId = new Map<string, any>()
  for (const link of links) {
    if (link.product && !byId.has(link.product_id)) {
      byId.set(link.product_id, link.product)
    }
  }

  // `q` is matched here, in memory, on rows already scoped to the partner. A
  // filter pushed down to the product list would go to the index engine.
  const matched = [...byId.values()]
    .filter((p) => (q ? productMatchesQuery(p, q) : true))
    .sort((a, b) => {
      const at = new Date(a?.created_at ?? 0).getTime()
      const bt = new Date(b?.created_at ?? 0).getTime()
      return bt - at || String(a?.id).localeCompare(String(b?.id))
    })

  return {
    products: matched.slice(offset, offset + limit),
    count: matched.length,
    offset,
    limit,
    partner_id: partnerId,
  }
}

/**
 * 🔴 Prove a product id from the URL is the calling partner's, and say which
 * warehouse its stock should be read at. NOT_FOUND otherwise, so the answer
 * does not confirm the id exists for someone else.
 *
 * Owned = sold in one of the partner's store channels, or tied to the partner
 * by the product ↔ owning-partner link (artisan proposals): the same two
 * rules `assertProductOwnership` uses for the `/partners/products/:id/*`
 * routes, except that this one checks every store, not only the first.
 */
export const resolveOwnedProduct = async (
  container: MedusaContainer,
  partnerId: string,
  productId: string
): Promise<{ locationId: string | null }> => {
  const query = container.resolve(ContainerRegistrationKeys.QUERY) as any
  const notFound = () =>
    new MedusaError(MedusaError.Types.NOT_FOUND, `Product ${productId} not found`)

  const { data: products = [] } = await query.graph({
    entity: "products",
    fields: ["id", "sales_channels.id"],
    filters: { id: productId },
  })
  const product = products[0]
  if (!product) throw notFound()

  const stores = await listPartnerStores(container, partnerId)
  const productChannels = new Set(
    ((product.sales_channels || []) as any[]).map((c) => c?.id)
  )
  const sellingStore = stores.find(
    (s) =>
      !!s.default_sales_channel_id &&
      productChannels.has(s.default_sales_channel_id)
  )
  if (sellingStore) {
    return { locationId: sellingStore.default_location_id ?? null }
  }

  const { data: ownerLinks = [] } = await query.graph({
    entity: partnerProductLink.entryPoint,
    fields: ["partner_id", "product_id"],
    filters: { product_id: productId },
  })
  if (ownerLinks.some((l: any) => l.partner_id === partnerId)) {
    return {
      locationId:
        stores.find((s) => s.default_location_id)?.default_location_id ?? null,
    }
  }

  throw notFound()
}
