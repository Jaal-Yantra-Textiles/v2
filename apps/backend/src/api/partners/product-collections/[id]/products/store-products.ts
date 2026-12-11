import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

/**
 * PURE: the ids in `ids` that are not products sold in `channelId`.
 * `products` is what the database returned for those ids (missing ids are
 * simply absent, so they count as outside the channel).
 */
export const productIdsOutsideChannel = (
  products: Array<{ id: string; sales_channels?: Array<{ id?: string | null } | null> | null }>,
  ids: string[],
  channelId: string | null | undefined
): string[] => {
  const inChannel = new Set(
    channelId
      ? products
          .filter((p) => (p.sales_channels || []).some((c) => c?.id === channelId))
          .map((p) => p.id)
      : []
  )
  return [...new Set(ids.filter((id) => !inChannel.has(id)))]
}

/**
 * Every product id named in a collection / category batch must be a product
 * of the partner's own store channel. Owning the collection in the URL says
 * nothing about owning the product ids in the body (audit 2026-12-11).
 * NOT_FOUND naming nothing, so a probe cannot confirm an id exists elsewhere.
 */
export const assertStoreOwnsProductIds = async (
  store: { default_sales_channel_id?: string | null },
  ids: Array<string | null | undefined> | undefined,
  container: MedusaContainer
): Promise<void> => {
  const wanted = [...new Set((Array.isArray(ids) ? ids : []).filter(Boolean) as string[])]
  if (!wanted.length) return

  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "products",
    fields: ["id", "sales_channels.id"],
    filters: { id: wanted },
  })
  if (productIdsOutsideChannel((data || []) as any[], wanted, store.default_sales_channel_id).length) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found")
  }
}
