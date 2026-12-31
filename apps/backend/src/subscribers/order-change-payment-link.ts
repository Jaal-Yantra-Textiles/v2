import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, OrderEditWorkflowEvents, OrderWorkflowEvents } from "@medusajs/framework/utils"

import { refreshPaymentLink, type RefreshReason } from "../lib/payments/order-link-refresh"

const REASONS: Record<string, RefreshReason> = {
  [OrderEditWorkflowEvents.CONFIRMED]: "order_edit",
  [OrderWorkflowEvents.CLAIM_CREATED]: "claim",
  [OrderWorkflowEvents.EXCHANGE_CREATED]: "exchange",
  [OrderWorkflowEvents.RETURN_REQUESTED]: "return",
  [OrderWorkflowEvents.RETURN_RECEIVED]: "return",
}

/**
 * A confirmed edit, claim, exchange or return that changes what the buyer owes
 * stops the unpaid payment link they hold and sends them a new one. The change
 * is already saved: nothing here can undo it, and a send that fails is shown
 * on the order.
 *
 * Medusa raises no event when a claim, exchange or return is CANCELLED:
 * `lib/payments/refresh-link-after-cancel` covers those.
 */
export default async function orderChangePaymentLink({ event, container }: SubscriberArgs<{ order_id?: string }>) {
  const orderId = event.data?.order_id
  if (!orderId) return
  const reason = REASONS[event.name]
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const out = await refreshPaymentLink(container, orderId, reason)
    if (out.outcome !== "none") {
      logger.info(`[payment-link] order ${orderId} changed (${reason}): old link closed, new link ${out.outcome}`)
    }
  } catch (e: any) {
    logger.error(`[payment-link] order ${orderId} changed, but its payment link could not be replaced: ${e?.message ?? e}`)
  }
}

export const config: SubscriberConfig = { event: Object.keys(REASONS) }
