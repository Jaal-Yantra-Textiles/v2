/**
 * #3062 — JYT's side of "the stock I bought arrived".
 *
 * A stock order is pieces a seller bought from a maker for themselves. The
 * seller's products and stock counts live on THEIR server, so JYT cannot add
 * the pieces; their server asks what was delivered and adds them.
 *
 * 🔑 `claimStockReceipt` is the guard against adding twice: it answers
 * `claimed: true` exactly once per order (under a lock), and the server adds
 * stock only on that answer. If the server then fails, the pieces are missing
 * and it says so (`stock_added: false` + a note the seller reads) — never
 * added twice.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"

import { JYT_LINK_MODULE } from "../modules/jyt_link"

const delivered = (partnerId: string) => ({ partner_id: partnerId, purpose: "stock", status: "delivered" })

/** Delivered stock orders of this seller that their server has not taken in yet, oldest first. */
export async function listStockToReceive(container: MedusaContainer, partnerId: string) {
  const svc: any = container.resolve(JYT_LINK_MODULE)
  const rows: any[] = await svc.listLinkMakerOrders(
    { ...delivered(partnerId), stock_received_at: null },
    { take: 200, order: { delivered_at: "ASC" } }
  )
  return {
    stock_orders: rows.map((r) => ({
      id: r.id,
      delivered_at: r.delivered_at ?? null,
      lines: ((r.lines as any[]) || []).map((l) => ({ item_id: String(l.item_id), quantity: Number(l.quantity) || 0 })),
    })),
  }
}

export type StockReceivedInput = { id: string; added?: boolean; note?: string }

/**
 * Without `added`: take the order in. `claimed` is true once only.
 * With `added`: write down how it went, on an order already taken in.
 */
export async function recordStockReceipt(container: MedusaContainer, partnerId: string, input: StockReceivedInput) {
  const svc: any = container.resolve(JYT_LINK_MODULE)
  const locking: any = container.resolve(Modules.LOCKING)
  return locking.execute(`jyt-link-stock-receipt:${input.id}`, async () => {
    const [row] = await svc.listLinkMakerOrders({ ...delivered(partnerId), id: input.id }, { take: 1 })
    if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "No delivered stock order with that id")
    if (input.added === undefined) {
      if (row.stock_received_at) return { id: row.id, claimed: false }
      await svc.updateLinkMakerOrders({ id: row.id, stock_received_at: new Date() })
      return { id: row.id, claimed: true }
    }
    if (!row.stock_received_at) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This stock order was not taken in yet")
    }
    await svc.updateLinkMakerOrders({
      id: row.id,
      stock_added: !!input.added,
      stock_note: input.note ? String(input.note).slice(0, 500) : null,
    })
    return { id: row.id, claimed: false, stock_added: !!input.added }
  })
}
