/**
 * The partner apps decode `order_lines[].inventory_items[].raw_materials` as a
 * LIST. The inventory_item ↔ raw_material link is 1:1, so the query returns a
 * single OBJECT (or null) — and kotlinx.serialization on Android refuses the
 * whole response, showing "The server sent an unexpected response" for any
 * order whose material carries raw-material data (founder, 2026-12-05).
 *
 * Always hand the apps arrays: inventory_items as an array, and each item's
 * raw_materials as an array (empty when there is none). The web portal reads
 * `material_name`, never this field.
 */
const toArray = <T>(v: T | T[] | null | undefined): T[] =>
  v == null ? [] : Array.isArray(v) ? v : [v]

export const normalizeLineInventoryItems = (items: unknown): any[] =>
  toArray(items as any).map((item: any) =>
    item && typeof item === "object"
      ? { ...item, raw_materials: toArray(item.raw_materials) }
      : item
  )
