import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import partnerProductLink from "../../../../../links/partner-product"

/**
 * PURE: the ids in `ids` the partner does not own. A product is owned when it
 * is sold in the store's `channelId`, or when it is linked to the partner via
 * the partner ↔ product ownership link (`linkedProductIds`, e.g. artisan
 * proposals that live outside the store channel). `products` is what the
 * database returned for those ids — missing ids are absent, so they never
 * count as owned, even if a stale link names them.
 */
export const productIdsOutsideChannel = (
  products: Array<{ id: string; sales_channels?: Array<{ id?: string | null } | null> | null }>,
  ids: string[],
  channelId: string | null | undefined,
  linkedProductIds: string[] = []
): string[] => {
  const linked = new Set(linkedProductIds)
  const owned = new Set(
    products
      .filter(
        (p) =>
          linked.has(p.id) ||
          (!!channelId && (p.sales_channels || []).some((c) => c?.id === channelId))
      )
      .map((p) => p.id)
  )
  return [...new Set(ids.filter((id) => !owned.has(id)))]
}

/**
 * Every product id named in a collection / category batch must be a product
 * of the partner's own store channel, or one linked to the partner (when
 * `partnerId` is given) through the partner ↔ product link. Owning the collection in the URL says
 * nothing about owning the product ids in the body (audit 2026-12-11).
 * NOT_FOUND naming nothing, so a probe cannot confirm an id exists elsewhere.
 */
export const assertStoreOwnsProductIds = async (
  store: { default_sales_channel_id?: string | null },
  ids: Array<string | null | undefined> | undefined,
  container: MedusaContainer,
  partnerId?: string
): Promise<void> => {
  const wanted = [...new Set((Array.isArray(ids) ? ids : []).filter(Boolean) as string[])]
  if (!wanted.length) return

  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "products",
    fields: ["id", "sales_channels.id"],
    filters: { id: wanted },
  })
  let linkedProductIds: string[] = []
  if (partnerId) {
    const { data: links } = await query.graph({
      entity: partnerProductLink.entryPoint,
      fields: ["partner_id", "product_id"],
      filters: { partner_id: partnerId, product_id: wanted } as any,
    })
    linkedProductIds = ((links || []) as any[])
      .filter((l) => l?.partner_id === partnerId)
      .map((l) => l.product_id)
  }
  if (
    productIdsOutsideChannel(
      (data || []) as any[],
      wanted,
      store.default_sales_channel_id,
      linkedProductIds
    ).length
  ) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found")
  }
}
