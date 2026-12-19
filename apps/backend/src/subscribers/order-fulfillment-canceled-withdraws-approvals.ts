import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"

import { withdrawFulfilmentApprovals } from "../lib/order-approval/order-approval"

/**
 * A cancelled fulfilment never shipped: withdraw the approvals it recorded
 * (2026-12-20). Customer answers are never touched. Never throws.
 */
export default async function orderFulfillmentCanceledWithdrawsApprovals({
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
