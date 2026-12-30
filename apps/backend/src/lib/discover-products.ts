import type { MedusaContainer } from "@medusajs/framework/types"

import { quoteOnlyProductIds } from "./quotes/quote-only-products"

/**
 * What a partner may find and copy from other shops: published, on sale in some
 * shop, not their own, and not a piece made for one buyer's quote.
 */
export const discoverableProducts = async <T extends { id: string; status?: unknown; sales_channels?: unknown }>(
  container: MedusaContainer,
  products: T[],
  ownChannelId: string | null | undefined
): Promise<T[]> => {
  const listed = products.filter((p) => {
    const channels = ((p.sales_channels ?? []) as Array<{ id: string } | null>).filter(Boolean)
    return p.status === "published" && channels.length > 0 && !channels.some((c) => c!.id === ownChannelId)
  })
  const forOneBuyer = await quoteOnlyProductIds(container, listed.map((p) => p.id))
  return listed.filter((p) => !forOneBuyer.has(p.id))
}
