import { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"

import { reportOrderReferral } from "../lib/jyt-order-referral"

/**
 * #3062 — on a dedicated store, tell JYT when a paid order arrived with a JYT
 * referral code, so JYT marks the sale as one it brought. Does nothing on JYT
 * itself (no link) or for an order with no such `ref`; never throws.
 */
export default async function orderPlacedReportReferralHandler({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  await reportOrderReferral(container, data.id)
}

export const config: SubscriberConfig = {
  event: "order.placed",
}
