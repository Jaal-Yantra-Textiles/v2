/**
 * What a box of garments weighs and measures when nobody has weighed it.
 * The same rule for every courier that prices a cart by weight.
 */

/** Grams for a number of pieces none of which has a weight. */
export function bracketGrams(quantity: number): number {
  if (quantity <= 1) return 400
  if (quantity <= 2) return 800
  if (quantity <= 3) return 1200
  if (quantity <= 5) return 2000
  if (quantity <= 10) return 3500
  return quantity * 500
}

const positive = (v: unknown): number => (Number(v) > 0 ? Number(v) : 0)

/** The parcel for cart or order lines, from their variants (grams, cm). */
export function estimateParcel(items: any[] | null | undefined) {
  let quantity = 0
  let grams = 0
  let length = 0
  let breadth = 0
  let height = 0
  for (const item of items ?? []) {
    const qty = positive(item?.quantity) || 1
    quantity += qty
    grams += positive(item?.variant?.weight) * qty
    length = Math.max(length, positive(item?.variant?.length))
    breadth = Math.max(breadth, positive(item?.variant?.width))
    height += positive(item?.variant?.height) * qty
  }
  return {
    weightGrams: grams || bracketGrams(quantity),
    box: { length: length || 30, breadth: breadth || 25, height: height || Math.max(3, quantity * 2) },
  }
}
