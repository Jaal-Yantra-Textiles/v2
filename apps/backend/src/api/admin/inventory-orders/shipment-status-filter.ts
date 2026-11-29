import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { FULLFILLED_ORDERS_MODULE } from "../../../modules/fullfilled_orders"
import InventoryOrdersInventoryShipmentsLink from "../../../links/inventory-orders-inventory-shipments"

/** Ceiling on shipments read for one filter. booking_pending is a handful. */
const MAX_SHIPMENTS = 5000

/**
 * Ids of inventory orders that have at least one shipment in `status`.
 *
 * Two indexed reads instead of a cross-module filter: the shipment rows with
 * that status (fullfilled_orders module), then the order ids on the
 * order↔shipment link table. Feeds `GET /admin/inventory-orders?shipment_status=`.
 */
export async function resolveOrderIdsByShipmentStatus(
  scope: { resolve: (key: string) => any },
  status: string
): Promise<string[]> {
  const fulfilledOrders: any = scope.resolve(FULLFILLED_ORDERS_MODULE)
  const shipments: Array<{ id: string }> = await fulfilledOrders.listInventoryShipments(
    { status },
    { select: ["id"], take: MAX_SHIPMENTS }
  )
  const shipmentIds = (shipments || []).map((s) => s.id).filter(Boolean)
  if (!shipmentIds.length) return []

  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: (InventoryOrdersInventoryShipmentsLink as any).entryPoint,
    fields: ["inventory_orders_id", "inventory_shipment_id"],
    filters: { inventory_shipment_id: shipmentIds },
  })
  return Array.from(
    new Set(
      ((data || []) as any[]).map((l) => l?.inventory_orders_id).filter(Boolean) as string[]
    )
  )
}

/**
 * Combine the shipment-status order ids with an optional `q` id search.
 * `q` here is an exact id match (the list route passes it as `id`), so the
 * result is the intersection.
 */
export function intersectOrderIdFilter(
  orderIds: string[],
  q?: string
): string[] {
  if (!q) return orderIds
  return orderIds.includes(q) ? [q] : []
}
