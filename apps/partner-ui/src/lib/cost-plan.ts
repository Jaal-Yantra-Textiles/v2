import type { CostPlanFabric } from "../hooks/api/partner-design-cost-plan"

const n = (v: number) => String(Math.round(v * 1000) / 1000)

/** The way to get a fabric: the existing take or ask screen, with the plan's amount filled in. Null = nothing to get from JYT. */
export const fabricLink = (
  designId: string,
  f: Pick<CostPlanFabric, "inventory_item_id" | "offer" | "buy" | "per_piece">,
  pieces: number | null,
  packs?: { quantity: number; in_stock: boolean } | null
): { action: "take" | "ask"; to: string } | null => {
  const buy = f.buy
  if (!buy?.action) return null
  const action = packs ? (packs.in_stock ? "take" : "ask") : buy.action
  const q = new URLSearchParams()
  if (action === "take") {
    const place = f.offer?.earmark_id ?? f.offer?.location_id
    q.set("item", place ? `${f.inventory_item_id}:${place}` : f.inventory_item_id)
    if (f.per_piece) q.set("per_piece", n(f.per_piece))
    if (pieces) q.set("pieces", String(pieces))
  } else {
    q.set("ask", f.inventory_item_id)
  }
  q.set("quantity", n(packs?.quantity ?? buy.quantity))
  return { action, to: `/designs/${designId}/add-inventory?${q}` }
}

/** A typed number: undefined = not one, null = emptied. */
export const typedNumber = (v: string): number | null | undefined => {
  if (!v.trim()) return null
  const x = Number(v)
  return Number.isFinite(x) && x >= 0 ? x : undefined
}
