/**
 * Who makes each fabric, as its PRODUCER may be told: the partner on an order
 * really placed for it, bought by JYT or by this producer. Two partners, or
 * none, is "not known". Only the name leaves here.
 *
 * feat/piece-cost-plan has the same rule plus a maker set by staff
 * (`readFabricMakers` in lib/material-suppliers, same arguments): when both are
 * on main, this file goes and its two callers import that one.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import inventoryOrderItemsLink from "../links/inventory-orders-inventory-items"

export type FabricMaker = { id: string; name: string | null }

const NOT_PLACED = new Set(["Pending", "Cancelled"])

export async function readFabricMakers(
  container: any,
  input: { producerId: string; materialsByItem: Record<string, string[]> }
): Promise<Record<string, FabricMaker>> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const itemIds = Object.keys(input.materialsByItem)
  const materialIds = Array.from(new Set(Object.values(input.materialsByItem).flat()))
  if (!materialIds.length) return {}
  const { data: links } = await query.graph({
    entity: inventoryOrderItemsLink.entryPoint,
    fields: ["inventory_order_line_id", "inventory_item_id"],
    filters: { inventory_item_id: itemIds },
  })
  const itemOfLine = new Map<string, string>((links ?? []).map((l: any) => [l.inventory_order_line_id, l.inventory_item_id]))
  const fields = ["id", "raw_material_id", "inventory_orders.id"]
  const [{ data: named }, { data: byItem }] = await Promise.all([
    query.graph({ entity: "inventory_order_line", fields, filters: { raw_material_id: materialIds } }),
    itemOfLine.size
      ? query.graph({ entity: "inventory_order_line", fields, filters: { id: [...itemOfLine.keys()] } })
      : Promise.resolve({ data: [] }),
  ])
  const ordersOf = new Map<string, Set<string>>()
  for (const l of [...(named ?? []), ...(byItem ?? [])] as any[]) {
    const orderId = l.inventory_orders?.id
    if (!orderId) continue
    const mats = l.raw_material_id ? [l.raw_material_id] : input.materialsByItem[itemOfLine.get(l.id) ?? ""] ?? []
    for (const m of mats) if (materialIds.includes(m)) ordersOf.set(m, (ordersOf.get(m) ?? new Set()).add(orderId))
  }
  const orderIds = [...new Set([...ordersOf.values()].flatMap((s) => [...s]))]
  if (!orderIds.length) return {}
  const { data: orders } = await query.graph({
    entity: "inventory_orders",
    fields: ["id", "status", "buyer_partner_id", "partner.id", "partner.name"],
    filters: { id: orderIds },
  })
  const makerOf = new Map<string, FabricMaker>()
  for (const o of (orders ?? []) as any[]) {
    const partner = Array.isArray(o.partner) ? null : o.partner
    if (!partner?.id || NOT_PLACED.has(o.status) || (o.buyer_partner_id && o.buyer_partner_id !== input.producerId)) continue
    makerOf.set(o.id, { id: partner.id, name: partner.name ?? null })
  }
  const out: Record<string, FabricMaker> = {}
  for (const [m, ids] of ordersOf) {
    const makers = new Map([...ids].flatMap((id) => (makerOf.has(id) ? [[makerOf.get(id)!.id, makerOf.get(id)!] as const] : [])))
    if (makers.size === 1) out[m] = [...makers.values()][0]
  }
  return out
}
