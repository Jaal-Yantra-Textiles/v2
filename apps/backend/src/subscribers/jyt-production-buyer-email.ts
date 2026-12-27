import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { PRODUCTION_EVENTS } from "../lib/jyt-production-link"
import { sendNotificationEmailWorkflow } from "../workflows/email/workflows/send-notification-email"

/**
 * #3062 slice 4 — on a dedicated store: when a production job tied to a buyer
 * order goes to the maker on JYT, the buyer gets the store's own "in
 * production" email (`order-in-production`). Once per job: the mirror row is
 * claimed before sending. Shipping to the buyer is the store's own order
 * fulfilment, with its own emails; nothing extra is sent here for it.
 */
export default async function jytProductionBuyerEmail({
  event,
  container,
}: SubscriberArgs<{ reference_id: string; to: string; order_id?: string | null }>) {
  const { reference_id, to, order_id } = event.data ?? ({} as any)
  if (!reference_id || !order_id || to !== "with_maker") return
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const claimed = await pg.raw(
    `update network_production_job set buyer_told_in_production_at = now(), updated_at = now()
      where reference_id = ? and order_id = ? and buyer_told_in_production_at is null and deleted_at is null returning id`,
    [reference_id, order_id]
  )
  if (!(claimed?.rows ?? []).length) return
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "order",
      fields: ["id", "display_id", "email", "items.title", "items.quantity", "shipping_address.first_name"],
      filters: { id: order_id },
    })
    const order = data?.[0]
    if (!order?.email) return
    await sendNotificationEmailWorkflow(container).run({
      input: {
        to: order.email,
        template: "order-in-production",
        data: {
          order_id: order.display_id ?? order.id,
          customer_name: order.shipping_address?.first_name ?? null,
          shipping_address: order.shipping_address ?? null,
          items: (order.items ?? []).map((i: any) => ({ title: i.title, quantity: i.quantity })),
        },
      },
    })
  } catch (e: any) {
    logger.warn(`[jyt-production] buyer email for ${reference_id} (order ${order_id}) not sent: ${e?.message || e}`)
  }
}

export const config: SubscriberConfig = {
  event: PRODUCTION_EVENTS.STATUS_CHANGED,
}
