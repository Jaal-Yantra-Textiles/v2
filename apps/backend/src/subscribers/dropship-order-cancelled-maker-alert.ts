import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { alertMakerOfCancelledOrder } from "../lib/dropship-maker-alerts"
import { networkOnly } from "../lib/instance-profile"

/**
 * A shared-store order is cancelled → the drop-ship maker who accepted it (or
 * booked its label) hears at once, on every channel, not to ship it (gap 1 of
 * #3096). Before this the order simply vanished from their list, sometimes
 * after they had packed it and printed the label. Best-effort.
 *
 * Kill switch: DROPSHIP_MAKER_ALERTS=false (the same one as new-order alerts).
 */
async function dropshipOrderCancelledMakerAlert({ event, container }: SubscriberArgs<{ id: string }>) {
  if (process.env.DROPSHIP_MAKER_ALERTS === "false") return
  const orderId = event.data?.id
  if (!orderId) return
  try {
    await alertMakerOfCancelledOrder(container, orderId)
  } catch (e: any) {
    container.resolve(ContainerRegistrationKeys.LOGGER).warn(`[dropship-alert] cancelled order ${orderId}: ${e?.message || e}`)
  }
}

export const config: SubscriberConfig = {
  event: "order.canceled",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(dropshipOrderCancelledMakerAlert)
