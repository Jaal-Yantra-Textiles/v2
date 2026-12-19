/**
 * #2935 — what a partner's stock row IS, so the Inventory page can show
 * MATERIALS by default.
 *
 * Every product variant gets an inventory item stocked at the partner's
 * warehouse, so the page used to list a partner's finished products ("Queen ·
 * White" bed sheet, "10 m pack") among their fabric and yarn — dogfooded on
 * 2026-12-19. A producer looks at Inventory to see what they can make things
 * FROM. So:
 *
 *  · `material` — linked to a raw material, or a stock row the partner added
 *    themselves (no product behind it): always shown.
 *  · `fabric_product` — a product the partner sells that is itself cloth
 *    (sold by length, or a fabric HS code, or typed/categorised as fabric):
 *    shown, because it can be cut and made into something.
 *  · `product` — any other finished product: hidden unless asked for.
 */
export type InventoryItemKind = "material" | "fabric_product" | "product"

export type ProductFacts = {
  hs_code?: string | null
  metadata?: Record<string, any> | null
  type_value?: string | null
  category_names?: string[] | null
}

/**
 * HS headings for woven / knitted / special FABRIC (cloth by the metre), not
 * made-up articles. 5007 silk; 5111–5113 wool; 5208–5212 cotton; 5309–5311
 * bast; 5407–5408 filament; 5512–5516 staple; 58 special fabrics; 60 knitted.
 */
const FABRIC_HEADINGS = [
  "5007", "5111", "5112", "5113",
  "5208", "5209", "5210", "5211", "5212",
  "5309", "5310", "5311", "5407", "5408",
  "5512", "5513", "5514", "5515", "5516",
]
const LENGTH_UNITS = new Set(["metre", "meter", "m", "yard", "yd", "metres", "meters"])
const FABRIC_WORD = /\b(fabric|yardage|cloth|textile by length)\b/i

/** PURE: is this product cloth sold to be made into something? */
export function isFabricProduct(p: ProductFacts | null | undefined): boolean {
  if (!p) return false
  const hs = String(p.hs_code ?? "").replace(/\D/g, "")
  if (hs.length >= 4 && (FABRIC_HEADINGS.includes(hs.slice(0, 4)) || hs.startsWith("58") || hs.startsWith("60"))) {
    return true
  }
  const unit = String(p.metadata?.unit ?? "").trim().toLowerCase()
  if (LENGTH_UNITS.has(unit)) return true
  if (p.type_value && FABRIC_WORD.test(p.type_value)) return true
  return (p.category_names ?? []).some((c) => FABRIC_WORD.test(String(c)))
}

/**
 * PURE: classify one stock row.
 *
 * A raw-material link wins over everything (a yarn that is ALSO sold as a
 * product is still a material). With no product behind it, a row is the
 * partner's own stock and counts as material. Otherwise it is a product, and
 * a fabric one if ANY of its products is cloth.
 */
export function classifyInventoryItem(facts: {
  has_raw_material: boolean
  products: ProductFacts[]
}): InventoryItemKind {
  if (facts.has_raw_material) return "material"
  if (!facts.products.length) return "material"
  return facts.products.some(isFabricProduct) ? "fabric_product" : "product"
}
