import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"

import { recordApprovalsOnFulfilment } from "../lib/order-approval/order-approval"

/**
 * Shipping a made-to-order piece records its approval (2026-12-20), so the
 * per-piece approval chain matches what left the workshop. Sends nothing,
 * raises no balance. Never throws: a fulfilment must not fail on this.
 */
export default async function orderFulfilledRecordsApprovals({
  event: { data },
  container,
}: SubscriberArgs<{ order_id: string; fulfillment_id: string }>) {
  if (!data?.order_id || !data?.fulfillment_id) return
  await recordApprovalsOnFulfilment(container, {
    order_id: data.order_id,
    fulfillment_id: data.fulfillment_id,
  })
}

export const config: SubscriberConfig = {
  event: "order.fulfillment_created",
}
