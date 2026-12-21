/**
 * Stock entered at product create (#2992): an optional `stock_quantity` per
 * variant, written as the stocked quantity at the partner's own warehouse in
 * the same workflow that creates the product.
 *
 * PURE. The route reads the quantities, refuses bad ones before anything is
 * created, and strips the field (core `createProducts` does not know it).
 */

export type InitialStockEntry = { title: string; quantity: number }

const hasKitItems = (variant: Record<string, any>) =>
  Array.isArray(variant?.inventory_items) &&
  variant.inventory_items.some((i: any) => i?.inventory_item_id)

/**
 * Reads `variants[].stock_quantity`. Returns the entries with a quantity above
 * 0, plain-word problems, and the body without the field.
 *
 * Blank / null / 0 = nothing to write (the variant starts at 0, as before).
 */
export const initialStockInBody = (
  body: Record<string, any>
): {
  entries: InitialStockEntry[]
  problems: string[]
  body: Record<string, any>
} => {
  const variants: any[] = Array.isArray(body?.variants) ? body.variants : []
  const entries: InitialStockEntry[] = []
  const problems: string[] = []

  variants.forEach((v, i) => {
    const raw = v?.stock_quantity
    if (raw === undefined || raw === null || raw === "") {
      return
    }
    const name = v?.title || `Variant ${i + 1}`
    const qty = Number(raw)
    if (!Number.isInteger(qty) || qty < 0) {
      problems.push(`${name}: stock must be a whole number, 0 or more.`)
      return
    }
    if (qty === 0) {
      return
    }
    if (!v?.manage_inventory) {
      problems.push(
        `${name}: stock is only counted when Managed inventory is ticked.`
      )
      return
    }
    if (hasKitItems(v)) {
      problems.push(
        `${name}: a kit takes its stock from its items. Add stock to those items instead.`
      )
      return
    }
    entries.push({ title: String(v?.title ?? ""), quantity: qty })
  })

  const titles = entries.map((e) => e.title)
  const dupes = [...new Set(titles.filter((t, i) => titles.indexOf(t) !== i))]
  if (dupes.length) {
    problems.push(
      `Two variants are called ${dupes.join(", ")}. Give each a different title to enter its stock.`
    )
  }

  const cleaned = variants.length
    ? {
        ...body,
        variants: variants.map((v) => {
          if (!v || typeof v !== "object" || !("stock_quantity" in v)) {
            return v
          }
          const { stock_quantity: _drop, ...rest } = v
          return rest
        }),
      }
    : body

  return { entries, problems, body: cleaned }
}

/**
 * Created variants → the stock item each quantity goes on. Only a managed
 * variant with exactly one item of its own (required 1) gets stock; anything
 * else is skipped rather than guessed.
 */
export const stockWrites = (
  entries: InitialStockEntry[],
  createdVariants: Array<{
    title?: string | null
    manage_inventory?: boolean | null
    inventory_items?: Array<{
      inventory_item_id?: string | null
      required_quantity?: number | null
      inventory?: { id?: string | null } | null
    }> | null
  }>
): Array<{ inventory_item_id: string; quantity: number }> => {
  const out: Array<{ inventory_item_id: string; quantity: number }> = []
  for (const entry of entries) {
    const variant = createdVariants.find((v) => (v.title ?? "") === entry.title)
    if (!variant?.manage_inventory) {
      continue
    }
    const items = variant.inventory_items ?? []
    if (items.length !== 1 || Number(items[0]?.required_quantity ?? 1) !== 1) {
      continue
    }
    const id = items[0]?.inventory_item_id ?? items[0]?.inventory?.id
    if (id) {
      out.push({ inventory_item_id: id, quantity: entry.quantity })
    }
  }
  return out
}
