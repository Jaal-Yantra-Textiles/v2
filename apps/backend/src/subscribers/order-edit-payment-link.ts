import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, OrderEditWorkflowEvents } from "@medusajs/framework/utils"

import { refreshPaymentLinkAfterEdit } from "../lib/payments/order-link-refresh"

/**
 * A confirmed edit that changes what the buyer owes stops the unpaid payment
 * link they hold and sends them a new one. The edit is already saved: nothing
 * here can undo it, and a send that fails is shown on the order.
 */
export default async function orderEditPaymentLink({ event, container }: SubscriberArgs<{ order_id?: string }>) {
  const orderId = event.data?.order_id
  if (!orderId) return
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const out = await refreshPaymentLinkAfterEdit(container, orderId)
    if (out.outcome !== "none") {
      logger.info(`[payment-link] order ${orderId} edited: old link closed, new link ${out.outcome}`)
    }
  } catch (e: any) {
    logger.error(`[payment-link] order ${orderId} edited, but its payment link could not be replaced: ${e?.message ?? e}`)
  }
}

export const config: SubscriberConfig = { event: OrderEditWorkflowEvents.CONFIRMED }
