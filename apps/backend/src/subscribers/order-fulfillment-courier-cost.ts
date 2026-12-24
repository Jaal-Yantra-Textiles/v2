import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { recordDelhiveryCostForFulfillment } from "../lib/record-courier-cost"
import { networkOnly } from "../lib/instance-profile"

/**
 * A fulfilment booked with Delhivery on our account: charge the freight to the
 * partner's payout (see recordDelhiveryCostForFulfillment).
 */
async function orderFulfillmentCourierCost({
  event: { data },
  container,
}: SubscriberArgs<{ order_id: string; fulfillment_id: string }>) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const r = await recordDelhiveryCostForFulfillment(container, data)
    if (r.recorded) {
      logger.info(`[courier-cost] order ${data.order_id} fulfillment ${data.fulfillment_id}: Delhivery ₹${r.amount} charged to the partner`)
    } else if (r.reason === "no quote" || r.reason === "no pincode") {
      logger.warn(`[courier-cost] order ${data.order_id} fulfillment ${data.fulfillment_id}: freight NOT charged (${r.reason})`)
    }
  } catch (e: any) {
    logger.warn(`[courier-cost] order ${data.order_id}: could not record Delhivery cost: ${e?.message}`)
  }
}

export const config: SubscriberConfig = {
  event: "order.fulfillment_created",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(orderFulfillmentCourierCost)
