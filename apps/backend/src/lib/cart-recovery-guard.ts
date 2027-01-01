import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/**
 * Never chase a buyer who already bought.
 *
 * The "Cart Recovery — Hourly Discoverer" visual flow looks at one cart at a
 * time. A buyer who retries payment leaves a trail of carts behind the one
 * that became the order, and each of those still looks abandoned. Order #5024:
 * Kamala paid on 3 Dec after several attempts, then got four "you left
 * something in your cart" mails on 3 and 4 Dec.
 *
 * The flow's classify body lives in the database and sees only carts, so the
 * guard sits here, in typed code, on the send itself: a cart-abandoned mail is
 * dropped when an order was placed by the same email or the same customer at
 * or after the moment that cart was created.
 */

export const CART_ABANDONED_TEMPLATE = "cart-abandoned"

/** PURE — the cart id a recovery mail is about (`cart_id`, or the /r/cart/:id link). */
export function cartIdFromRecoveryData(data: Record<string, any> | undefined | null): string | null {
  if (!data) return null
  if (typeof data.cart_id === "string" && data.cart_id) return data.cart_id
  const url = typeof data.cart_url === "string" ? data.cart_url : ""
  const m = url.match(/\/r\/cart\/([^/?#]+)/)
  return m ? decodeURIComponent(m[1]) : null
}

/**
 * The order that makes this recovery mail pointless, or null to send it.
 * Fails open (returns null) only when it cannot read at all — a lookup error
 * must not silence every recovery mail.
 */
export async function orderPlacedSinceCart(
  container: any,
  args: { to: string; data?: Record<string, any> | null; now?: Date }
): Promise<{ order_id: string; display_id?: number | null } | null> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const cartId = cartIdFromRecoveryData(args.data)

    let since: Date | null = null
    const emails = new Set<string>()
    const customerIds = new Set<string>()
    if (args.to) {
      emails.add(args.to)
      emails.add(args.to.toLowerCase())
    }
    if (cartId) {
      const { data: carts } = await query.graph({
        entity: "cart",
        fields: ["id", "created_at", "email", "customer_id", "customer.email"],
        filters: { id: cartId },
      })
      const cart = carts?.[0]
      if (cart?.created_at) since = new Date(cart.created_at)
      for (const e of [cart?.email, cart?.customer?.email]) {
        if (e) {
          emails.add(e)
          emails.add(String(e).toLowerCase())
        }
      }
      if (cart?.customer_id) customerIds.add(cart.customer_id)
    }
    // No cart to date it by: the flow only mails carts idle up to 7 days.
    if (!since) since = new Date((args.now ?? new Date()).getTime() - 8 * 86400000)

    const createdSince = { $gte: since.toISOString() }
    const lookups: Array<Record<string, any>> = []
    if (emails.size) lookups.push({ email: Array.from(emails), created_at: createdSince })
    if (customerIds.size) lookups.push({ customer_id: Array.from(customerIds), created_at: createdSince })

    for (const filters of lookups) {
      const { data: orders } = await query.graph({
        entity: "order",
        fields: ["id", "display_id", "canceled_at"],
        filters,
        pagination: { take: 5 },
      })
      const live = (orders || []).find((o: any) => !o?.canceled_at)
      if (live) return { order_id: live.id, display_id: live.display_id ?? null }
    }
    return null
  } catch (e: any) {
    logger?.warn?.(`[cart-recovery-guard] could not check for a later order (${args.to}): ${e?.message || e}`)
    return null
  }
}
