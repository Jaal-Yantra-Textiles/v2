import { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { recordOrderSource } from "../lib/order-source"

/**
 * #2732 — record where the order came from (order.metadata.source): our store
 * or a partner's, and the referral link / campaign / referrer the buyer
 * arrived through. Separate subscriber so it can never break confirmation or
 * fee accrual; failures are logged and swallowed.
 */
export default async function orderPlacedRecordSourceHandler({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    await recordOrderSource(container, data.id)
  } catch (e: any) {
    logger?.warn?.(`[order.placed] order source not recorded for ${data.id}: ${e?.message || e}`)
  }
}

export const config: SubscriberConfig = {
  event: "order.placed",
}
