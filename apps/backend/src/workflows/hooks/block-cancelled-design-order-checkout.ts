import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import { MedusaError } from "@medusajs/framework/utils"

import { assertCourierCodAllowed } from "../../lib/cod/assert-courier-cod"
import { refuseUnpaidReplacedCart } from "../../lib/quotes/quote-cart"
import { assertCartCreditUsable } from "../../lib/store-credit/cart"

/**
 * A cancelled design order cannot be checked out.
 *
 * Cancelling a design order is a stamp on its cart (`metadata.cancelled_at`,
 * see `decideCancel`). The admin detail page stops showing the checkout link
 * and the `/r/cart/:id` redirect sends the buyer to the shop instead, but a
 * buyer who still has the cart open, or the raw cart id, could complete it
 * through the store API: nothing on the checkout path read the stamp. That
 * is a payment taken for an order we told the buyer is off.
 *
 * `validate` runs before payment authorization, so refusing here takes no
 * money.
 */
completeCartWorkflow.hooks.validate(async ({ cart }, ctx?: { container: any }) => {
  const cancelledAt = (cart as any)?.metadata?.cancelled_at
  if (typeof cancelledAt === "string" && cancelledAt.trim()) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This order was cancelled and can no longer be paid for. Please contact us for a new link."
    )
  }

  // #2608: the buyer accepted a newer quote for the same brief.
  if (ctx?.container) await refuseUnpaidReplacedCart(ctx.container, (cart as any).id)

  // 🔑 Medusa allows ONE handler per hook, so every completeCart validation
  // lives in this handler. Courier cash on delivery (2026-11-27):
  await assertCourierCodAllowed(cart, ctx?.container)

  // Scoped store credit (2026-12-23): a credit that expired, was cancelled,
  // or is not for this cart's store is refused before any money is taken.
  await assertCartCreditUsable(ctx?.container, cart as any)
})
