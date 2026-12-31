import { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { refundDepositOfCancelledOrder } from "../lib/buying-requests/deposit"
import { networkOnly } from "../lib/instance-profile"

/**
 * A cancelled order gives back the buying request deposit that was taken off
 * it (#2984). Core refunds the order's own payments only.
 */
async function orderCanceledRefundEnquiryDeposit({ event: { data }, container }: SubscriberArgs<{ id: string }>) {
  try {
    await refundDepositOfCancelledOrder(container, data.id)
  } catch (e: any) {
    ;(container.resolve(ContainerRegistrationKeys.LOGGER) as any).error(
      `[buying-request] deposit of cancelled order ${data.id} not refunded: ${e?.message ?? e}`
    )
  }
}

export const config: SubscriberConfig = { event: "order.canceled" }

export default networkOnly(orderCanceledRefundEnquiryDeposit)
