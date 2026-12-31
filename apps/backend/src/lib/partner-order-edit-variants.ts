/**
 * PURE: may a partner add these variants to an order edit?
 *
 * 🔴 2026-12-11 follow-up (#2854): the add-items route took `items[].variant_id`
 * from the body unchecked, so a partner could put ANY variant on the platform
 * (ours, another partner's) onto their own order — at its price, reserving its
 * stock. A variant is allowed only when its product is sold in the partner
 * store's default sales channel.
 *
 * Returns the requested ids that are missing or not in the channel. Empty =
 * allowed. An empty request is the workflow's problem, not an ownership one.
 */
export const requestedVariantIds = (body: unknown): string[] => {
  const items = (body as any)?.items
  if (!Array.isArray(items)) return []
  return [
    ...new Set(
      items.map((i: any) => i?.variant_id).filter((v: unknown): v is string => typeof v === "string" && v.length > 0)
    ),
  ]
}

/** Items whose `variant_id` is absent or not a string: refused outright. */
export const hasItemWithoutVariant = (body: unknown): boolean => {
  const items = (body as any)?.items
  if (!Array.isArray(items)) return false
  return items.some((i: any) => typeof i?.variant_id !== "string" || !i.variant_id)
}

export const unownedVariantIds = (
  requestedIds: string[],
  variants: Array<{ id?: string | null; product?: { sales_channels?: Array<{ id?: string | null } | null> | null } | null }>,
  salesChannelId: string | null | undefined
): string[] => {
  if (!salesChannelId) return [...requestedIds]
  const owned = new Set(
    variants
      .filter((v) =>
        (v?.product?.sales_channels ?? []).some((sc) => sc?.id === salesChannelId)
      )
      .map((v) => v.id)
  )
  return requestedIds.filter((id) => !owned.has(id))
}
