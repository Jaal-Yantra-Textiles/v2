import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { alertMakersOfNewOrder } from "../lib/dropship-maker-alerts"
import { networkOnly } from "../lib/instance-profile"

/**
 * A buyer's order is placed → every maker who drop-ships a line of it hears
 * about it at once: bell + push in the partner app, and a WhatsApp
 * (`lib/dropship-maker-alerts`). Best-effort: a failed message never touches
 * the order.
 *
 * Kill switch: DROPSHIP_MAKER_ALERTS=false.
 */
async function dropshipOrderMakerAlert({ event, container }: SubscriberArgs<{ id: string }>) {
  if (process.env.DROPSHIP_MAKER_ALERTS === "false") return
  const orderId = event.data?.id
  if (!orderId) return
  try {
    await alertMakersOfNewOrder(container, orderId)
  } catch (e: any) {
    const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
    logger.warn(`[dropship-alert] order ${orderId}: ${e?.message || e}`)
  }
}

export const config: SubscriberConfig = {
  event: "order.placed",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(dropshipOrderMakerAlert)
