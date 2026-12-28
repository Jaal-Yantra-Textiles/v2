import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"

import { tellBuyerInProduction } from "../lib/jyt-production-buyer-email"
import { PRODUCTION_EVENTS } from "../lib/jyt-production-link"

/**
 * #3062 slice 4 — on a dedicated store: when a production job tied to a buyer
 * order goes to the maker on JYT, the buyer gets the store's own "in
 * production" email (`order-in-production`). Once per order per job (see
 * `tellBuyerInProduction`). An order tied after the maker started is told at
 * the tie (`linkJobToOrder`). Shipping to the buyer is the store's own order
 * fulfilment, with its own emails; nothing extra is sent here for it.
 */
export default async function jytProductionBuyerEmail({
  event,
  container,
}: SubscriberArgs<{ reference_id: string; to: string; order_id?: string | null }>) {
  const { reference_id, to, order_id } = event.data ?? ({} as any)
  if (!reference_id || !order_id || to !== "with_maker") return
  await tellBuyerInProduction(container, reference_id, order_id)
}

export const config: SubscriberConfig = {
  event: PRODUCTION_EVENTS.STATUS_CHANGED,
}
