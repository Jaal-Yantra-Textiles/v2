/**
 * #2935 — what a partner's stock row IS, for two questions:
 *  · the partner's own Inventory page (materials by default), and
 *  · what OTHER partners may buy from them (supplier catalog + purchases).
 *
 * Every product variant gets an inventory item stocked at the partner's
 * warehouse, so without this a partner's finished products ("Queen · White"
 * bed sheet) sat among their yarn and fabric, and were offered to other
 * partners to buy. The owner decides per product (`partner_trade_listing`):
 *
 *  · `material` — linked to a raw material, or a stock row with no product
 *    behind it (the partner's own stock): always shown, always buyable.
 *  · `open_to_partners` — a product the owner opened to other partners.
 *  · `product` — any other product: hidden from Inventory unless asked for,
 *    and never offered to other partners.
 */
export type InventoryItemKind = "material" | "open_to_partners" | "product"

/** PURE: classify one stock row. A raw-material link wins over everything. */
export function classifyInventoryItem(facts: {
  has_raw_material: boolean
  product_ids: string[]
  /** Products the OWNER of this stock opened to other partners. */
  open_product_ids: Set<string>
}): InventoryItemKind {
  if (facts.has_raw_material) return "material"
  if (!facts.product_ids.length) return "material"
  return facts.product_ids.some((id) => facts.open_product_ids.has(id)) ? "open_to_partners" : "product"
}

/** PURE: may another partner buy this row? */
export function isBuyableByPartners(kind: InventoryItemKind): boolean {
  return kind !== "product"
}
