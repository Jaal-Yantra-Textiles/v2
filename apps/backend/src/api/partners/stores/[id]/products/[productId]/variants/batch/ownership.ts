import { missingOwnedIds } from "../../../../../../helpers"

/**
 * PURE: the variant ids a batch names in `update` / `delete` that are NOT
 * variants of the product in the URL. Owning the product says nothing about
 * owning the variant ids in the body — without this a partner could edit or
 * delete another store's variant through their own product's batch route.
 */
export const strayBatchVariantIds = (
  productVariantIds: Array<string | null | undefined>,
  body: { update?: unknown; delete?: unknown }
): string[] => {
  const updateIds = Array.isArray(body.update)
    ? body.update.map((u: any) => (typeof u?.id === "string" ? u.id : null))
    : []
  const deleteIds = Array.isArray(body.delete)
    ? body.delete.map((d: any) => (typeof d === "string" ? d : d?.id ?? null))
    : []
  return missingOwnedIds(productVariantIds, [...updateIds, ...deleteIds])
}
