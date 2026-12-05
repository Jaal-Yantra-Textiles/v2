import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { flushDesignNotices } from "../lib/design-notices"

/**
 * Sends queued customer design emails, ONE per customer per kind, once that
 * customer's notices have been quiet for a minute (lib/design-notices.ts).
 */
export default async function flushDesignNoticesJob(container: MedusaContainer) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const r = await flushDesignNotices(container)
    if (r.groups) {
      logger.info(
        `[design-notices] sent ${r.emails} email(s) covering ${r.designs} design(s); ${r.failed} failed (will retry)`
      )
    }
  } catch (e: any) {
    logger.warn(`[design-notices] flush failed: ${e?.message || e}`)
  }
}

export const config = {
  name: "flush-design-notices",
  schedule: "* * * * *",
}
