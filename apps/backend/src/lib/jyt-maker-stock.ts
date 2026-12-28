/**
 * #3062 — the STORE's side of "the stock I bought from a maker arrived".
 *
 * Every 10 minutes (sync-jyt-maker-orders): ask JYT which stock orders were
 * delivered, and add the pieces to the product marked with that maker item.
 *
 * It adds by itself only when there is ONE place the pieces can go: one
 * product marked with the item, with one variant, counted in one location.
 * Anything else (sizes, two warehouses, no product marked) is not guessed:
 * the order is recorded as "not added" with the reason, and the seller adds
 * the pieces by hand.
 *
 * 🔑 Order of steps: work out where the pieces go (reads only) → ask JYT to
 * take the order in (`claimed` is true once) → add → tell JYT how it went.
 * A crash after the claim leaves the pieces NOT added, never added twice.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { isLinkConfigured, linkRequest } from "./jyt-link"
import { MAKER_ITEM_KEY } from "./jyt-maker-fulfilment"

export type StockTarget =
  | { ok: true; inventory_item_id: string; location_id: string; product_id: string }
  | { ok: false; note: string }

/** PURE — where the pieces of one maker item go, from the products marked with it. Never guesses. */
export function stockTargetOf(products: any[]): StockTarget {
  if (!products.length) return { ok: false, note: "No product here is marked with this maker item. Add the pieces to your stock yourself." }
  if (products.length > 1) {
    return { ok: false, note: `${products.length} products are marked with this maker item. Add the pieces to the right one yourself.` }
  }
  const product = products[0]
  const variants = (product.variants || []) as any[]
  if (variants.length !== 1) {
    return { ok: false, note: `"${product.title}" has ${variants.length} variants. Add the pieces to the right ones yourself.` }
  }
  const variant = variants[0]
  if (variant.manage_inventory === false) {
    return { ok: false, note: `"${product.title}" does not count stock, so there was nothing to add.` }
  }
  const items = (variant.inventory_items || []) as any[]
  if (items.length !== 1 || !items[0]?.inventory_item_id) {
    return { ok: false, note: `"${product.title}" has no single stock item to add to. Add the pieces yourself.` }
  }
  const levels = ((items[0].inventory?.location_levels || []) as any[]).filter((l) => l?.location_id)
  if (levels.length !== 1) {
    return {
      ok: false,
      note: `"${product.title}" is stocked in ${levels.length} locations. Add the pieces to the right one yourself.`,
    }
  }
  return { ok: true, inventory_item_id: String(items[0].inventory_item_id), location_id: String(levels[0].location_id), product_id: String(product.id) }
}

async function productsMarkedWith(container: MedusaContainer, itemId: string) {
  const knex: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const { rows } = await knex.raw(`select id from product where deleted_at is null and metadata->>?::text = ? limit 5`, [MAKER_ITEM_KEY, itemId])
  const ids = (rows || []).map((r: any) => String(r.id))
  if (!ids.length) return []
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "title",
      "variants.id",
      "variants.manage_inventory",
      "variants.inventory_items.inventory_item_id",
      "variants.inventory_items.inventory.location_levels.location_id",
    ],
    filters: { id: ids },
  })
  return (data || []) as any[]
}

type Order = { id: string; lines: Array<{ item_id: string; quantity: number }> }

/** The job. A no-op on JYT itself. */
export async function receiveMakerStock(container: MedusaContainer, request: typeof linkRequest = linkRequest) {
  if (!isLinkConfigured()) return { received: 0, added: 0 }
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const inventory: any = container.resolve(Modules.INVENTORY)
  const { stock_orders } = await request<{ stock_orders: Order[] }>("/link/stock-orders")
  let received = 0
  let added = 0
  for (const order of stock_orders || []) {
    try {
      // Reads only, before the claim: a read that fails leaves the order for the next run.
      const plan: Array<{ target: StockTarget; quantity: number }> = []
      for (const line of order.lines || []) {
        if (!(line.quantity > 0)) continue
        plan.push({ target: stockTargetOf(await productsMarkedWith(container, line.item_id)), quantity: line.quantity })
      }
      const claim = await request<{ claimed: boolean }>("/link/stock-orders/received", { body: { id: order.id } })
      if (!claim?.claimed) continue
      received++
      const undecided = plan.find((p) => !p.target.ok)
      let outcome: { added: boolean; note?: string }
      if (!plan.length) outcome = { added: false, note: "The order had no pieces on it." }
      else if (undecided) outcome = { added: false, note: (undecided.target as any).note }
      else {
        try {
          for (const p of plan) {
            const t = p.target as Extract<StockTarget, { ok: true }>
            await inventory.adjustInventory(t.inventory_item_id, t.location_id, p.quantity)
          }
          outcome = { added: true }
          added++
        } catch (e: any) {
          outcome = { added: false, note: `Could not add the pieces (${String(e?.message || e).slice(0, 200)}). Add them yourself.` }
        }
      }
      await request("/link/stock-orders/received", { body: { id: order.id, ...outcome } })
    } catch (e: any) {
      logger?.warn?.(`[jyt-link] stock order ${order.id} not taken in: ${e?.message || e}`)
    }
  }
  return { received, added }
}
