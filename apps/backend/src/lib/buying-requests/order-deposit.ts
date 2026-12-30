import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import { COLLECTED_BY_FIELDS, HELD_DEPOSIT_KEY, collectedSplit } from "../payments/collected-by"

/**
 * Write on each order the buying request deposit that was taken off it, and
 * who holds that money (#2984).
 *
 * 🔴 The deposit is a payment of its own, made before the order existed: on
 * the order it only shows as a lower total. JYT holds it even where the rest
 * was paid into the partner's own account, so whoever works out who has the
 * money (`collectedSplit`) must read the order through here first. Changes
 * and returns the same orders.
 */
export async function withHeldDeposits<T extends { id?: any }>(container: MedusaContainer, orders: T[]): Promise<T[]> {
  const service = container.resolve(PARTNER_QUOTE_MODULE, { allowUnregistered: true }) as any
  const ids = orders.map((o) => o?.id).filter(Boolean)
  if (!service || !ids.length) return orders
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: links } = await query.graph({ entity: "order_cart", fields: ["order_id", "cart_id"], filters: { order_id: ids } })
  const cartOf = new Map<string, string>((links ?? []).map((l: any) => [l.order_id, l.cart_id]))
  if (!cartOf.size) return orders
  const deposits: any[] = await service.listPartnerQuoteEnquiryDeposits(
    { credited_cart_id: [...cartOf.values()], status: "credited" },
    { take: null }
  )
  if (!deposits.length) return orders

  const prefix = "payment_collections."
  const { data: collections } = await query.graph({
    entity: "payment_collection",
    fields: COLLECTED_BY_FIELDS.map((f) => f.slice(prefix.length)),
    filters: { id: deposits.map((d) => d.payment_collection_id) },
  })
  const byCart = new Map(deposits.map((d) => [d.credited_cart_id, d]))
  for (const order of orders) {
    const deposit = byCart.get(cartOf.get(order?.id))
    if (!deposit) continue
    const paid = (collections ?? []).filter((c: any) => c.id === deposit.payment_collection_id)
    const side = collectedSplit({ payment_collections: paid }).by === "seller" ? "seller" : "jyt"
    ;(order as any)[HELD_DEPOSIT_KEY] = { jyt: 0, seller: 0, [side]: Number(deposit.amount) }
  }
  return orders
}
