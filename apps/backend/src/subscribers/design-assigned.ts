import { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { queueDesignNotice } from "../lib/design-notices"
import { networkOnly } from "../lib/instance-profile"

async function designAssignedHandler({
  event: { data },
  container,
}: SubscriberArgs<{
  design_id: string
  customer_id: string
  design_name: string
  design_url?: string
  design_status?: string
}>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    // Queued, not sent: jobs/flush-design-notices sends one email per customer
    // for every design assigned to them in the same minute (2026-12-05).
    await queueDesignNotice(container, {
      kind: "assigned",
      design_id: data.design_id,
      design_name: data.design_name,
      design_url: data.design_url ?? null,
      design_status: data.design_status ?? null,
      customer_id: data.customer_id,
    })
  } catch (error) {
    logger.error("[design-assigned] Failed to send notification email:", error as Error)
  }
}

export const config: SubscriberConfig = {
  event: "design.assigned",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(designAssignedHandler)
