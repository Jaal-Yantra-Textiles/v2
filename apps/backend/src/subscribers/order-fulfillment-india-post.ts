import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { INDIA_POST_STORE_PROVIDER } from "../lib/india-post/store-parcel"
import { networkOnly } from "../lib/instance-profile"
import { sendManualBookingAlert } from "../workflows/inventory_orders/lib/manual-booking-alert"

/**
 * A shopper's order leaves by India Post: tell the team to book it by hand, and
 * tell them again when it is called off, because nothing else would stop them.
 */
async function orderFulfillmentIndiaPost({
  event: { name, data },
  container,
}: SubscriberArgs<{ order_id: string; fulfillment_id: string }>) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: found } = await query.graph({
    entity: "fulfillment",
    fields: ["id", "provider_id", "data", "created_at"],
    filters: { id: data.fulfillment_id },
  })
  const fulfillment: any = found[0]
  if (fulfillment?.provider_id !== INDIA_POST_STORE_PROVIDER) return
  const { data: orders } = await query.graph({
    entity: "order",
    fields: ["id", "display_id"],
    filters: { id: data.order_id },
  })
  const order = `order #${orders[0]?.display_id ?? data.order_id}`
  const number = fulfillment.data?.waybill
  const base = (process.env.MEDUSA_ADMIN_BACKEND_URL || "https://v3.jaalyantra.com").replace(/\/+$/, "")
  const common = {
    orderId: data.order_id,
    adminUrl: `${base}/app/orders/${data.order_id}`,
    shipmentId: fulfillment.id,
    carrier: "india_post",
    partnerName: `Store ${order}`,
  }
  if (name === "order.fulfillment_created") {
    await sendManualBookingAlert(container, "requested", {
      ...common,
      requestedAt: new Date(fulfillment.created_at).toISOString(),
      notes:
        `A shopper chose India Post on ${order}. Book it by hand, not on the contract account. ` +
        "Then add the article number and what it cost to the order.",
    })
    return
  }
  await sendManualBookingAlert(container, "cancelled", {
    ...common,
    awb: number ?? null,
    cancelledAt: new Date().toISOString(),
    reason: number
      ? `${order} was cancelled, but article ${number} is still booked: India Post has no way to cancel it. Don't hand it over.`
      : `${order} was cancelled. Don't book it, and take it out of the India Post cart if it is there.`,
  })
}

export const config: SubscriberConfig = {
  event: ["order.fulfillment_created", "order.fulfillment_canceled"],
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(orderFulfillmentIndiaPost)
