import { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { recordOrderRedemptions } from "../lib/store-credit/redemptions"

/**
 * Scoped store credit: when an order is placed, write what credit was spent on
 * it, whose money it was and what JYT owes the store's partner for it
 * (`store_credit_redemption`). The money itself was already debited by the
 * loyalty plugin while the cart completed.
 *
 * Idempotent (one row per grant per order), so a re-fired `order.placed` and
 * the fee subscriber calling the same function are both harmless. Best-effort:
 * a failure is logged and never breaks placement; the payout code works the
 * same figures out from the order when a row is missing.
 */
export default async function orderPlacedRecordStoreCreditHandler({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  try {
    const rows = await recordOrderRedemptions(container, data.id)
    if (rows.length) {
      container
        .resolve(ContainerRegistrationKeys.LOGGER)
        .info(`[order.placed] Recorded ${rows.length} store credit redemption(s) on order ${data.id}`)
    }
  } catch (e: any) {
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      .warn(`[order.placed] Recording store credit on order ${data.id} failed: ${e?.message || e}`)
  }
}

export const config: SubscriberConfig = {
  event: "order.placed",
}
