/** A material as any partner may read it: who gives the pack discount is between JYT and its supplier. */
export function withoutSupplyTerms<T>(item: T): T {
  for (const rm of [(item as any)?.raw_materials].flat()) if (rm) delete rm.pack_discount_from_supplier
  return item
}
