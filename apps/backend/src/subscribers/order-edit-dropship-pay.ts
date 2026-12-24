import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, OrderEditWorkflowEvents } from "@medusajs/framework/utils"

import { reviseLockedSupplierPay } from "../lib/dropship-supplier-pay"
import { syncStoreFeeLedger } from "../lib/seller-store-settlement"
import { networkOnly } from "../lib/instance-profile"

/**
 * Gap 4 of #2732 — an order edit confirmed after a drop-ship maker accepted
 * re-prices the maker's locked pay from the edited lines, so Who to pay and
 * the seller's share follow what is actually shipped. Best-effort: a failure
 * is logged and the edit stands.
 */
async function orderEditDropshipPay({
  event,
  container,
}: SubscriberArgs<{ order_id?: string }>) {
  const orderId = event.data?.order_id
  if (!orderId) return
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const revised = await reviseLockedSupplierPay(container, orderId)
    if (revised) {
      const last = revised.revisions?.[revised.revisions.length - 1]
      logger.info(`[dropship-pay] order ${orderId} edited: maker pay ₹${last?.from_total} → ₹${last?.to_total}`)
    }
  } catch (e: any) {
    logger.warn(`[dropship-pay] could not re-price maker pay on ${orderId}: ${e?.message || e}`)
  }
  // The fee ledger follows the (re-priced) maker pay. Never throws.
  await syncStoreFeeLedger(container, orderId)
}

export const config: SubscriberConfig = {
  event: OrderEditWorkflowEvents.CONFIRMED,
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(orderEditDropshipPay)
