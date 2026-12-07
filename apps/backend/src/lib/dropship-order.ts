import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { chooseOrderShipFrom, isDropshipPoint, readDropshipState } from "./dropship"

/**
 * #2745 — where a partner order's label is booked from. Reads the order and
 * hands the decision to the pure `chooseOrderShipFrom`.
 *
 * A product's drop-ship point is only trusted when it really is a drop-ship
 * point AND is linked to the order's sales channel (only switching drop-ship
 * on makes that link). Product metadata alone must never send a courier to
 * someone else's address.
 */
export async function orderShipFrom(container: any, orderId: string, ownLocationId: string | null) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: [
      "id",
      "sales_channel_id",
      "items.id",
      "items.product_id",
      "fulfillments.id",
      "fulfillments.location_id",
      "fulfillments.created_at",
      "fulfillments.canceled_at",
    ],
    filters: { id: orderId },
  })
  const order = data?.[0]
  const active = (order?.fulfillments || [])
    .filter((f: any) => !f.canceled_at)
    .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())

  const productIds = Array.from(new Set((order?.items || []).map((i: any) => i.product_id).filter(Boolean)))
  const pointByProduct = new Map<string, string>()
  if (productIds.length && order?.sales_channel_id) {
    const { data: products } = await query.graph({
      entity: "product",
      fields: ["id", "metadata"],
      filters: { id: productIds },
    })
    const claimed = new Map<string, string>()
    for (const p of products || []) {
      const state = readDropshipState(p.metadata)
      if (state) claimed.set(p.id, state.location_id)
    }
    if (claimed.size) {
      const { data: locations } = await query.graph({
        entity: "stock_location",
        fields: ["id", "metadata", "sales_channels.id"],
        filters: { id: Array.from(new Set(claimed.values())) },
      })
      const trusted = new Set(
        (locations || [])
          .filter(
            (l: any) =>
              isDropshipPoint(l) && (l.sales_channels || []).some((c: any) => c?.id === order.sales_channel_id)
          )
          .map((l: any) => l.id)
      )
      for (const [pid, loc] of claimed) if (trusted.has(loc)) pointByProduct.set(pid, loc)
    }
  }

  return chooseOrderShipFrom({
    own_location_id: ownLocationId,
    existing_fulfillment_location_id: active[0]?.location_id ?? null,
    line_points: (order?.items || []).map((i: any) => pointByProduct.get(i.product_id) ?? null),
  })
}
