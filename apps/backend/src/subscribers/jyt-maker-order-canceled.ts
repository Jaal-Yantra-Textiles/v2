import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { withdrawMakerOrder } from "../lib/jyt-maker-fulfilment"

/**
 * #3062 — on a dedicated instance: a cancelled order is withdrawn from the
 * JYT maker too (possible until the maker has booked a label). A failed try is
 * repeated by the `sync-jyt-maker-orders` job.
 */
export default async function jytMakerOrderCanceled({ event, container }: SubscriberArgs<{ id: string }>) {
  const orderId = event.data?.id
  if (!orderId) return
  try {
    await withdrawMakerOrder(container, orderId)
  } catch (e: any) {
    const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
    logger.warn(`[jyt-maker] order ${orderId} not withdrawn yet: ${e?.message || e}`)
  }
}

export const config: SubscriberConfig = {
  event: "order.canceled",
}
