import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import {
  INDIA_POST_AUTO_BOOK_EVENT,
  indiaPostAutoBookWorkflow,
} from "../workflows/inventory_orders/india-post-auto-booking"
import { networkOnly } from "../lib/instance-profile"

/**
 * Starts the long-running India Post booking workflow: it queues the booking
 * with the bot, then a background step checks the bot's job every 30 s until
 * it is booked, failed or given up (15 min). Outcomes are recorded on the
 * shipment and emailed to the team inside the workflow.
 */
async function indiaPostAutoBook({
  event,
  container,
}: SubscriberArgs<{ order_id?: string; shipment_id?: string; retry?: boolean; acting_email?: string }>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const orderId = event.data?.order_id
  const shipmentId = event.data?.shipment_id
  if (!orderId || !shipmentId) return
  try {
    const { transaction } = await indiaPostAutoBookWorkflow(container).run({
      input: {
        orderId: String(orderId),
        shipmentId: String(shipmentId),
        retry: !!event.data?.retry,
        actingEmail: event.data?.acting_email,
      },
    })
    logger.info(
      `[india-post-bot] started for ${shipmentId} on ${orderId} (workflow ${transaction?.transactionId ?? "?"})`
    )
  } catch (e: any) {
    logger.error(`[india-post-bot] ${shipmentId} on ${orderId} errored: ${e?.message || e}`)
  }
}

export const config: SubscriberConfig = {
  event: INDIA_POST_AUTO_BOOK_EVENT,
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(indiaPostAutoBook)
