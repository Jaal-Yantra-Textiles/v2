import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import {
  INDIA_POST_AUTO_BOOK_EVENT,
  indiaPostAutoBookWorkflow,
} from "../workflows/inventory_orders/india-post-auto-booking"
import { networkOnly } from "../lib/instance-profile"

/**
 * Starts the background work for one saved India Post booking. How it ends is
 * recorded on the booking and told to staff by the workflow; a booking whose
 * event was lost is picked up by the `sweep-courier-bookings` job.
 */
async function indiaPostAutoBook({ event, container }: SubscriberArgs<{ booking_id?: string }>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const bookingId = event.data?.booking_id
  if (!bookingId) return
  try {
    await indiaPostAutoBookWorkflow(container).run({ input: { bookingId } })
  } catch (e: any) {
    logger.error(`[india-post] booking ${bookingId} errored: ${e?.message || e}`)
  }
}

export const config: SubscriberConfig = {
  event: INDIA_POST_AUTO_BOOK_EVENT,
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(indiaPostAutoBook)
