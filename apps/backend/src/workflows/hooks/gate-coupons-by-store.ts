import { updateCartPromotionsWorkflow } from "@medusajs/medusa/core-flows"

import { assertCouponsAllowedOnCart, codesBeingApplied } from "../../lib/platform-coupon-gate"

/**
 * #3014 — JYT's coupons do not work in a partner's store unless that partner
 * switched it on. Every way a code reaches a cart (new cart, cart update, the
 * promotions route) runs this workflow, so one check here covers them all.
 *
 * 🔑 Medusa allows ONE handler per hook: any other check on applying a
 * coupon belongs in this handler too.
 */
updateCartPromotionsWorkflow.hooks.validate(async ({ input, cart }: any, ctx?: { container: any }) => {
  const codes = codesBeingApplied(input)
  if (!codes.length || !ctx?.container) return
  await assertCouponsAllowedOnCart(ctx.container, cart, codes)
})
