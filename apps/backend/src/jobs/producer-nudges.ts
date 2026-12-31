import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { networkOnly } from "../lib/instance-profile"
import { runProducerNudges } from "../lib/producer-nudges"

/** Reminders to producers (lib/producer-nudges.ts). Off until PRODUCER_NUDGES has a start date. */
async function producerNudges(container: MedusaContainer) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const sent = await runProducerNudges(container)
    if (sent.length) logger.info(`[producer-nudges] sent ${sent.length}`)
  } catch (e: any) {
    logger.warn(`[producer-nudges] round failed: ${e?.message ?? e}`)
  }
}

export const config = {
  name: "producer-nudges",
  schedule: "50 * * * *",
}

// JYT network work, off on a partner's store instance.
export default networkOnly(producerNudges)
