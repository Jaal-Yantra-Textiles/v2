import { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { restoreOrderRedemptions } from "../lib/store-credit/redemptions"

/**
 * Scoped store credit: a cancelled order gives the credit spent on it back to
 * the grants it came from. Core's cancel refunds only captured PAYMENTS, and
 * the loyalty plugin gives nothing back on a cancel, so without this the
 * customer's credit would be gone with no order to show for it.
 *
 * Once per redemption (`restored_at`), so a double-fired `order.canceled`
 * credits nothing twice. A partial refund is NOT handled here: staff give a
 * new credit for that. Best-effort: logged, never thrown.
 */
export default async function orderCanceledRestoreStoreCreditHandler({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const restored = await restoreOrderRedemptions(container, data.id)
    for (const r of restored) {
      logger.info(`[order.canceled] Gave ${r.amount} of store credit back to ${r.grant_id} for order ${data.id}`)
    }
  } catch (e: any) {
    logger.warn(`[order.canceled] Giving store credit back for order ${data.id} failed: ${e?.message || e}`)
  }
}

export const config: SubscriberConfig = {
  event: "order.canceled",
}
