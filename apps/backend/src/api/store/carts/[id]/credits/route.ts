import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { applyCreditToCart, cartCreditState, removeCreditFromCart } from "../../../../../lib/store-credit/cart"
import type { StoreApplyCreditBody } from "../../../../../lib/store-credit/validators"

const who = (req: AuthenticatedMedusaRequest) => ({
  customerId: req.auth_context.actor_id,
  authIdentityId: req.auth_context.auth_identity_id ?? null,
})

/**
 * Store credit on a cart, for the signed-in customer (customer auth required).
 *
 * The response is built by hand, with no query config, so the store field
 * allowlist has nothing to strip.
 *
 * GET /store/carts/:id/credits
 *   What credit the customer can use on THIS cart (right store, right
 *   currency, not expired), what is on it now, and the most that can be
 *   applied. Credit that does not work here is listed with the reason.
 *
 *   `email_verified: false` means this sign-in proved no address (password
 *   sign-in): nothing is listed, ask for a sign-in by emailed code.
 *   `partner_credit_cap` / `partner_credit_cap_message`: the most of the
 *   store's own credit this cart can carry (what the store earns on it).
 *
 * 200: { store_credit: CartCreditView }  (see lib/store-credit/cart.ts)
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  res.json({ store_credit: await cartCreditState(req.scope, req.params.id, who(req)) })
}

/**
 * POST /store/carts/:id/credits   { amount? }
 *   Use `amount` of credit on the cart, or as much as possible when omitted.
 *   Replaces any store credit already on it, and takes the same credit off
 *   the customer's other open carts (`removed_from_other_carts`: their ids).
 *   The cart must be the customer's
 *   own (attach it first: POST /store/carts/:id/customer). 400 with a plain
 *   reason when the credit is for another store, the store does not accept
 *   JYT credit, the currency differs, or the amount is too high.
 */
export const POST = async (req: AuthenticatedMedusaRequest<StoreApplyCreditBody>, res: MedusaResponse) => {
  const amount = req.validatedBody?.amount ?? null
  res.json({ store_credit: await applyCreditToCart(req.scope, req.params.id, who(req), amount) })
}

/**
 * DELETE /store/carts/:id/credits
 *   Take all store credit off the cart. Nothing was spent yet (credit is only
 *   debited when the order is placed), so nothing needs giving back.
 */
export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  res.json({ store_credit: await removeCreditFromCart(req.scope, req.params.id, who(req)) })
}
