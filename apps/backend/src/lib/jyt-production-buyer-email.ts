import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { sendNotificationEmailWorkflow } from "../workflows/email/workflows/send-notification-email"

/**
 * #3062 slice 4 — tell the buyer of `order_id` that the pieces for their order
 * are with the maker (`order-in-production`), from the store's own templates.
 *
 * Once per order per job: the order is added to the mirror row's
 * `buyer_told_order_ids` before sending, and only if it is not there yet and
 * the job is still tied to it. So a re-tie to another order tells the new
 * buyer, and nothing tells the same buyer twice (a retried event, a sync and a
 * tie racing). Called by the STATUS_CHANGED → with_maker subscriber and when an
 * order is tied to a job the maker already started.
 */
export async function tellBuyerInProduction(container: any, referenceId: string, orderId: string) {
  if (!referenceId || !orderId) return false
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const claimed = await pg.raw(
    `update network_production_job
        set buyer_told_in_production_at = now(),
            buyer_told_order_ids = array_append(coalesce(buyer_told_order_ids, '{}'::text[]), ?::text),
            updated_at = now()
      where reference_id = ? and order_id = ? and deleted_at is null
        and not (?::text = any(coalesce(buyer_told_order_ids, '{}'::text[])))
      returning id`,
    [orderId, referenceId, orderId, orderId]
  )
  if (!(claimed?.rows ?? []).length) return false
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "order",
      fields: ["id", "display_id", "email", "items.title", "items.quantity", "shipping_address.first_name"],
      filters: { id: orderId },
    })
    const order = data?.[0]
    if (!order?.email) return false
    await sendNotificationEmailWorkflow(container).run({
      input: {
        to: order.email,
        template: "order-in-production",
        data: {
          order_id: order.display_id ?? order.id,
          // The order's own id: whose shop it is (their own wording).
          _order_id: order.id,
          customer_name: order.shipping_address?.first_name ?? null,
          shipping_address: order.shipping_address ?? null,
          items: (order.items ?? []).map((i: any) => ({ title: i.title, quantity: i.quantity })),
        },
      },
    })
    return true
  } catch (e: any) {
    logger.warn(`[jyt-production] buyer email for ${referenceId} (order ${orderId}) not sent: ${e?.message || e}`)
    return false
  }
}
