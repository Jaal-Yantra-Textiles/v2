import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { resolveInventoryOrderDestination } from "./order-destination"

/**
 * #2732 S1c — goods that fail our quality check with "replace" go back to the
 * weaver. They were counted into the PRODUCER's warehouse on receipt, so they
 * come out again here; otherwise the producer's stock shows cloth they no
 * longer have (seen in the local end-to-end run on 2026-12-03: 4 m on the
 * shelf, 2 m of it failed).
 *
 * The receipt ledger (`line_fulfillments`) is NOT touched: supplier billing
 * and short-delivery records read it as "what arrived", and that stays true.
 * Only the stock level moves, and the check row records exactly what moved.
 */

export type StockMoves = {
  location_id: string
  removed: Array<{ inventory_item_id: string; quantity: number }>
  restored_at: string | null
}

export type StockAction = "take_out" | "put_back" | "none"

/**
 * PURE — what a new check does to the producer's stock, given whether an
 * earlier check's removal is still in force.
 *
 * - failed + replace, nothing out yet → take the goods out;
 * - anything else while goods are out → put them back (the decision changed);
 * - otherwise nothing (a repeat "replace" leaves them out once).
 */
export function stockActionForCheck(
  check: { result: string; outcome?: string | null },
  goodsAreOut: boolean
): StockAction {
  const sendsBack = check.result === "failed" && check.outcome === "replace"
  if (sendsBack && !goodsAreOut) return "take_out"
  if (!sendsBack && goodsAreOut) return "put_back"
  return "none"
}

/**
 * PURE — how much to take out per item: what was received, but never more
 * than is on the shelf (some may already have been used or moved).
 */
export function planRemoval(
  received: Array<{ inventory_item_id: string; quantity: number }>,
  onShelf: Map<string, number>
): Array<{ inventory_item_id: string; quantity: number }> {
  const byItem = new Map<string, number>()
  for (const r of received) {
    if (!r.inventory_item_id || !(r.quantity > 0)) continue
    byItem.set(r.inventory_item_id, (byItem.get(r.inventory_item_id) ?? 0) + r.quantity)
  }
  const out: Array<{ inventory_item_id: string; quantity: number }> = []
  for (const [item, qty] of byItem) {
    const take = Math.min(qty, Math.max(0, onShelf.get(item) ?? 0))
    if (take > 0) out.push({ inventory_item_id: item, quantity: Math.round(take * 1000) / 1000 })
  }
  return out
}

/** The open (not yet restored) removal among a purchase's checks, newest first. */
export function openRemoval(checks: Array<{ id: string; stock_moves?: StockMoves | null }>) {
  for (const c of checks) {
    const m = c.stock_moves
    if (m && !m.restored_at && (m.removed ?? []).length) return { check_id: c.id, moves: m }
  }
  return null
}

/** Take the received goods out of the order's destination (the producer's warehouse). */
export async function takeFailedGoodsOut(container: any, orderId: string): Promise<StockMoves | null> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const inventory: any = container.resolve(Modules.INVENTORY)
  const locationId = await resolveInventoryOrderDestination(container, orderId)
  if (!locationId) return null

  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: ["id", "orderlines.id", "orderlines.inventory_items.id", "orderlines.line_fulfillments.quantity_delta"],
    filters: { id: orderId },
  })
  const received = ((data?.[0]?.orderlines ?? []) as any[]).map((l) => {
    const item = Array.isArray(l.inventory_items) ? l.inventory_items[0] : l.inventory_items
    const qty = ((l.line_fulfillments ?? []) as any[]).reduce((s, f) => s + (Number(f?.quantity_delta) || 0), 0)
    return { inventory_item_id: item?.id as string, quantity: qty }
  })
  const itemIds = Array.from(new Set(received.map((r) => r.inventory_item_id).filter(Boolean)))
  if (!itemIds.length) return null

  const levels: any[] = await inventory.listInventoryLevels({ inventory_item_id: itemIds, location_id: locationId })
  const onShelf = new Map<string, number>(levels.map((l) => [l.inventory_item_id, Number(l.stocked_quantity) || 0]))
  const removed = planRemoval(received, onShelf)
  if (!removed.length) return null

  const done: typeof removed = []
  try {
    for (const r of removed) {
      await inventory.adjustInventory(r.inventory_item_id, locationId, -r.quantity)
      done.push(r)
    }
  } catch (e) {
    // Never leave half the goods out: undo what moved, then fail the decision.
    for (const r of done) await inventory.adjustInventory(r.inventory_item_id, locationId, r.quantity).catch(() => null)
    throw e
  }
  return { location_id: locationId, removed, restored_at: null }
}

/** Put back exactly what `takeFailedGoodsOut` took. */
export async function putFailedGoodsBack(container: any, moves: StockMoves): Promise<void> {
  const inventory: any = container.resolve(Modules.INVENTORY)
  for (const r of moves.removed ?? []) {
    if (r.quantity > 0) await inventory.adjustInventory(r.inventory_item_id, moves.location_id, r.quantity)
  }
}

/** Undo a `putFailedGoodsBack` (workflow compensation). */
export async function takeBackOutAgain(container: any, moves: StockMoves): Promise<void> {
  const inventory: any = container.resolve(Modules.INVENTORY)
  for (const r of moves.removed ?? []) {
    if (r.quantity > 0) await inventory.adjustInventory(r.inventory_item_id, moves.location_id, -r.quantity).catch(() => null)
  }
}
