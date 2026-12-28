import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { sendMakerOrder } from "../lib/jyt-maker-fulfilment"

/**
 * #3062 — on a dedicated instance: a buyer's order with lines a JYT maker
 * ships is sent to JYT the moment it is placed. Best-effort here: a send that
 * fails is tried again by the `sync-jyt-maker-orders` job. A no-op on JYT
 * itself (the link is not set up there).
 */
export default async function jytMakerOrderPlaced({ event, container }: SubscriberArgs<{ id: string }>) {
  const orderId = event.data?.id
  if (!orderId) return
  try {
    await sendMakerOrder(container, orderId)
  } catch (e: any) {
    const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
    logger.warn(`[jyt-maker] order ${orderId} not sent yet: ${e?.message || e}`)
  }
}

export const config: SubscriberConfig = {
  event: "order.placed",
}
