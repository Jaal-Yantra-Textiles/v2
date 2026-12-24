import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"

import { withdrawFulfilmentApprovals } from "../lib/order-approval/order-approval"
import { networkOnly } from "../lib/instance-profile"

/**
 * A cancelled fulfilment never shipped: withdraw the approvals it recorded
 * (2026-12-20). Customer answers are never touched. Never throws.
 */
async function orderFulfillmentCanceledWithdrawsApprovals({
  event: { data },
  container,
}: SubscriberArgs<{ order_id: string; fulfillment_id: string }>) {
  if (!data?.order_id || !data?.fulfillment_id) return
  await withdrawFulfilmentApprovals(container, {
    order_id: data.order_id,
    fulfillment_id: data.fulfillment_id,
  })
}

export const config: SubscriberConfig = {
  event: "order.fulfillment_canceled",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(orderFulfillmentCanceledWithdrawsApprovals)
