import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { PARTNER_WORK_ORDERS_CHANNEL } from "../../workflows/inventory_orders/dual-write-unified-order"

/**
 * Is this order id a work order?
 *
 * A work order is EITHER a `work_order` row OR a core order in the internal
 * work-orders channel. Both, because the S1 shadow write is best-effort: a
 * mirror whose shadow sync failed still has no `work_order` row.
 *
 * One reader for the partner guard (#2265 S3a) and the admin guard (#2305),
 * so the two can never disagree about what a work order is.
 */
export const isWorkOrder = async (orderId: string, container: any): Promise<boolean> => {
  if (!orderId) return false
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

  const { data: workOrders } = await query.graph({
    entity: "work_order",
    fields: ["id"],
    filters: { id: orderId },
  })
  if ((workOrders?.length ?? 0) > 0) return true

  const salesChannels: any = container.resolve(Modules.SALES_CHANNEL)
  const [channel] = await salesChannels.listSalesChannels({
    name: PARTNER_WORK_ORDERS_CHANNEL,
  })
  if (!channel) return false

  const { data: orders } = await query.graph({
    entity: "orders",
    fields: ["id"],
    filters: { id: orderId, sales_channel_id: channel.id },
  })
  return (orders?.length ?? 0) > 0
}
