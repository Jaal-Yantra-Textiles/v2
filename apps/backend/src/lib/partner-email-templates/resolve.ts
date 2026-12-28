import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { resolveRetailPartnerId } from "../../modules/partner_billing/resolve-retail-partner"
import { isStoreInstance } from "../instance-profile"
import { isPartnerEmailKey } from "./catalogue"

/**
 * THE one resolver for "whose shop is this buyer email from?" on shared JYT.
 *
 * Every buyer email goes through `fetchEmailTemplateStep`, so this is asked
 * there, once, instead of in each of the ~18 senders.
 *
 *  1. A sender that names its partner (`data._sender_partner_id`) wins.
 *  2. Otherwise the order the email is about (`data._order_id`, `data.order_id`,
 *     `data.order.id` or `data.orderId`): the partner whose store's default sales channel the
 *     order sits in. The RETAIL rule only, on purpose: the partner↔order link
 *     names a maker doing work for an order, not the shop the buyer bought from.
 *  3. Anything else: null, and the email goes out exactly as today.
 *
 * Only for the keys a partner may word (`PARTNER_EMAILS`); never on a store
 * instance (it is one partner's shop, its rows are already the shop's). Never
 * throws: an email is never held up by this lookup.
 */
export function orderIdFromEmailData(data: Record<string, any> | null | undefined): string | null {
  if (!data || typeof data !== "object") return null
  // `_order_id` is the sender's explicit hint; `order_id` is often the display
  // number in older payloads, so only a real `order_…` id counts.
  const candidates = [data._order_id, data.order_id, data.order?.id, data.orderId]
  for (const c of candidates) {
    if (typeof c === "string" && /^order_[A-Za-z0-9]+$/.test(c)) return c
  }
  return null
}

export async function resolveEmailPartnerId(
  container: any,
  templateKey: string,
  data: Record<string, any> | null | undefined
): Promise<string | null> {
  if (isStoreInstance()) return null
  if (!isPartnerEmailKey(templateKey)) return null
  const named = data?._sender_partner_id
  if (typeof named === "string" && named.trim()) return named.trim()

  const orderId = orderIdFromEmailData(data)
  if (!orderId) return null
  try {
    const query = container.resolve(ContainerRegistrationKeys.QUERY) as any
    const { data: orders } = await query.graph({
      entity: "order",
      fields: ["id", "sales_channel_id"],
      filters: { id: orderId },
    })
    const salesChannelId = orders?.[0]?.sales_channel_id ?? null
    return await resolveRetailPartnerId(container, salesChannelId)
  } catch {
    return null
  }
}
