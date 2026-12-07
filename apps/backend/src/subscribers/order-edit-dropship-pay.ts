import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, OrderEditWorkflowEvents } from "@medusajs/framework/utils"

import { reviseLockedSupplierPay } from "../lib/dropship-supplier-pay"

/**
 * Gap 4 of #2732 — an order edit confirmed after a drop-ship maker accepted
 * re-prices the maker's locked pay from the edited lines, so Who to pay and
 * the seller's share follow what is actually shipped. Best-effort: a failure
 * is logged and the edit stands.
 */
export default async function orderEditDropshipPay({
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
}

export const config: SubscriberConfig = {
  event: OrderEditWorkflowEvents.CONFIRMED,
}
