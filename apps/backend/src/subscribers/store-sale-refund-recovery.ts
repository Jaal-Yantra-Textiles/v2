import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, OrderWorkflowEvents, PaymentEvents } from "@medusajs/framework/utils"

import { recoverOverpaidStoreSale } from "../lib/seller-store-settlement"
import { networkOnly } from "../lib/instance-profile"

/**
 * A refund or a cancel on a store sale the seller was ALREADY paid for →
 * a partner credit for the overpaid part, to come off their next payout
 * (founder 2026-12-07). The maker's pay is never touched by a refund.
 * Best-effort: a failure is logged; the refund stands.
 */
async function storeSaleRefundRecovery({ event, container }: SubscriberArgs<{ id: string }>) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    let orderId: string | undefined
    if (event.name === PaymentEvents.REFUNDED) {
      const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "payment",
        fields: ["id", "payment_collection.order.id"],
        filters: { id: event.data?.id },
      })
      orderId = data?.[0]?.payment_collection?.order?.id
    } else {
      orderId = event.data?.id
    }
    if (!orderId) return
    const credit = await recoverOverpaidStoreSale(container, orderId)
    if (credit) {
      logger.info(`[store-sale] order ${orderId} refunded after payout: credit ₹${credit.amount} on ${credit.partner_id}`)
    }
  } catch (e: any) {
    logger.warn(`[store-sale] refund recovery for ${event.data?.id}: ${e?.message || e}`)
  }
}

export const config: SubscriberConfig = {
  event: [PaymentEvents.REFUNDED, OrderWorkflowEvents.CANCELED],
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(storeSaleRefundRecovery)
