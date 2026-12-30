import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { tellRequestStaff } from "../lib/buying-requests/notice"
import { networkOnly } from "../lib/instance-profile"
import { isReplacedCart, quoteOfCart } from "../lib/quotes/quote-cart"

/**
 * #2608: a payment that was already on its way when the buyer accepted a newer
 * quote of the same brief. It became an order, because money that arrived must
 * never get lost. The buyer now has two quotes for the same pieces, so a person
 * decides with them which one stays.
 */
async function tellOfReplacedQuoteOrder({ event: { data }, container }: SubscriberArgs<{ id: string }>) {
  try {
    const { data: links } = await (container.resolve(ContainerRegistrationKeys.QUERY) as any).graph({
      entity: "order_cart",
      fields: ["cart_id"],
      filters: { order_id: data.id },
    })
    const cartId = links?.[0]?.cart_id
    if (!(await isReplacedCart(container, cartId))) return
    const quote = await quoteOfCart(container, cartId)
    await tellRequestStaff(
      container,
      "An order was paid on a replaced quote",
      `Order ${data.id} was paid on quote ${quote.id}, after ${quote.email_sent_to ?? "the buyer"} accepted a newer quote for the same brief. Ask them which one they want and refund the other.`,
      `replaced-quote-order:${data.id}`
    )
  } catch (e: any) {
    ;(container.resolve(ContainerRegistrationKeys.LOGGER) as any).error(
      `[quote] order ${data.id}: could not check for a replaced quote: ${e?.message ?? e}`
    )
  }
}

export const config: SubscriberConfig = { event: "order.placed" }

export default networkOnly(tellOfReplacedQuoteOrder)
