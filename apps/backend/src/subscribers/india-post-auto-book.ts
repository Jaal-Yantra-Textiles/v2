import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import {
  autoBookIndiaPostShipment,
  INDIA_POST_AUTO_BOOK_EVENT,
} from "../workflows/inventory_orders/india-post-auto-booking"

/**
 * Books an India Post request through the booking bot, off the partner's
 * request (a booking takes ~75 s). The bot's own failures are recorded on the
 * shipment and emailed to the team inside `autoBookIndiaPostShipment`.
 */
export default async function indiaPostAutoBook({
  event,
  container,
}: SubscriberArgs<{ order_id?: string; shipment_id?: string; retry?: boolean; acting_email?: string }>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const orderId = event.data?.order_id
  const shipmentId = event.data?.shipment_id
  if (!orderId || !shipmentId) return
  try {
    const outcome = await autoBookIndiaPostShipment(container as any, {
      orderId: String(orderId),
      shipmentId: String(shipmentId),
      retry: !!event.data?.retry,
      actingEmail: event.data?.acting_email,
    })
    const detail =
      outcome.status === "booked"
        ? `AWB ${outcome.awb}, ref ${outcome.bookingRef ?? "?"}`
        : outcome.status === "skipped"
          ? outcome.reason
          : outcome.error
    logger.info(`[india-post-bot] ${shipmentId} on ${orderId}: ${outcome.status} (${detail})`)
  } catch (e: any) {
    logger.error(`[india-post-bot] ${shipmentId} on ${orderId} errored: ${e?.message || e}`)
  }
}

export const config: SubscriberConfig = {
  event: INDIA_POST_AUTO_BOOK_EVENT,
}
