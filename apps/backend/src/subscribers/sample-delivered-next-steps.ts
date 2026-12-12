import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { sendSampleNextSteps } from "../lib/sample-next-steps"

/**
 * #2732 — a sample (product type "Sample") was delivered: email the buyer
 * how to go into production (producer partner, partner without the plan, or
 * someone new). Runs alongside the delivered email and the feedback ask.
 * Best-effort: never breaks delivery processing.
 */
export default async function sampleDeliveredNextStepsHandler({
  event: { data },
  container,
}: SubscriberArgs<{ id: string; no_notification?: boolean }>) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const r = await sendSampleNextSteps(container, {
      fulfillment_id: data.id,
      no_notification: data.no_notification,
    })
    if (r.sent) logger.info(`[sample-next-steps] sent (${r.kind}) for ${r.order_id}`)
  } catch (e: any) {
    logger.warn(`[sample-next-steps] failed for fulfillment ${data.id}: ${e?.message ?? e}`)
  }
}

export const config: SubscriberConfig = {
  event: "delivery.created",
}
