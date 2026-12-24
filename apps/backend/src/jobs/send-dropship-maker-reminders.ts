import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { remindMakersOfWaitingOrders } from "../lib/dropship-maker-alerts"
import { networkOnly } from "../lib/instance-profile"

/**
 * A drop-ship order the maker still hasn't accepted 24 hours after it was
 * placed gets ONE reminder (bell + push + WhatsApp). Repeat runs are no-ops
 * for an order already reminded.
 *
 * Kill switch: DROPSHIP_MAKER_ALERTS=false.
 */
async function sendDropshipMakerReminders(container: MedusaContainer) {
  if (process.env.DROPSHIP_MAKER_ALERTS === "false") return
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const sent = await remindMakersOfWaitingOrders(container)
    if (sent.length) logger.info(`[dropship-alert] reminders: ${sent.length}`)
  } catch (e: any) {
    logger.warn(`[dropship-alert] reminders failed: ${e?.message || e}`)
  }
}

export const config = {
  name: "send-dropship-maker-reminders",
  // Every 3 hours: a reminder lands within 3 hours of the 24-hour mark.
  schedule: "15 */3 * * *",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(sendDropshipMakerReminders)
