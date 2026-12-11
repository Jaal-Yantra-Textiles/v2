/**
 * PURE: what does `POST /partners/order-edits/:id/items/:itemId` update?
 *
 * Medusa admin has TWO routes for this, each with its own workflow:
 *   - `/admin/order-edits/:id/items/item/:item_id` → an item that was ON the
 *     order: `orderEditUpdateItemQuantityWorkflow({ order_id, items: [{ id, quantity, … }] })`
 *   - `/admin/order-edits/:id/items/:action_id`   → an item ADDED in this edit:
 *     `updateOrderEditAddItemWorkflow({ order_id, action_id, data })`
 *
 * partner-ui calls this ONE route for both: an original item sends its line
 * item id (`ordli_…`), an added item sends its ITEM_ADD action id
 * (`ordchact_…`). Before 2026-12-11 the route ran the quantity workflow for
 * both and passed `item_id` (a key that workflow ignores; it reads `items[]`),
 * so neither update worked. The id prefix now decides, matching admin.
 *
 * Only the fields admin's validators accept are forwarded.
 */
export type OrderEditItemUpdatePlan =
  | {
      kind: "original_item"
      items: Array<{
        id: string
        quantity: number
        unit_price?: number | null
        compare_at_unit_price?: number | null
        internal_note?: string | null
      }>
    }
  | {
      kind: "added_item"
      action_id: string
      data: {
        quantity?: number
        unit_price?: number | null
        compare_at_unit_price?: number | null
        internal_note?: string | null
      }
    }

const pickEditFields = (raw: Record<string, unknown>) => {
  const out: Record<string, unknown> = {}
  for (const key of ["quantity", "unit_price", "compare_at_unit_price", "internal_note"]) {
    if (raw[key] !== undefined) out[key] = raw[key]
  }
  return out
}

export const planOrderEditItemUpdate = (
  paramId: string,
  body: unknown
): OrderEditItemUpdatePlan => {
  const fields = pickEditFields((body ?? {}) as Record<string, unknown>)
  if (paramId.startsWith("ordli_")) {
    return {
      kind: "original_item",
      items: [{ ...(fields as any), id: paramId }],
    }
  }
  return { kind: "added_item", action_id: paramId, data: fields as any }
}
