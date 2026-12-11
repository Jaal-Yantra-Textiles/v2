/**
 * PURE: the partner-scoped entity ids a product-create body names — its
 * collection and its categories — so the route can prove the partner owns
 * them before the product is created. Accepts both `categories: [{ id }]`
 * (the admin shape) and `category_ids: string[]`. `type_id` is global by
 * design and deliberately not returned.
 */
export const productBodyEntityIds = (
  body: Record<string, any> | null | undefined
): { collectionIds: string[]; categoryIds: string[] } => {
  const collectionIds =
    typeof body?.collection_id === "string" && body.collection_id
      ? [body.collection_id]
      : []

  const fromObjects = Array.isArray(body?.categories)
    ? body!.categories.map((c: any) => (typeof c === "string" ? c : c?.id))
    : []
  const fromIds = Array.isArray(body?.category_ids) ? body!.category_ids : []
  const categoryIds = [
    ...new Set(
      [...fromObjects, ...fromIds].filter(
        (id: unknown): id is string => typeof id === "string" && id.length > 0
      )
    ),
  ]

  return { collectionIds, categoryIds }
}
