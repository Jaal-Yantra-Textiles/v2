/**
 * #2732 — the buyer ticks "made to order, no change of mind" at checkout.
 *
 * GET  /store/carts/:id/made-to-order-terms → { required, accepted, text, version }
 * POST /store/carts/:id/made-to-order-terms { accepted: true } → records it
 *
 * The timestamp and wording are written by the server, never taken from the
 * client. Medusa copies cart metadata onto the order when the cart completes,
 * so the order keeps the tick (see lib/made-to-order-terms.ts).
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import {
  MADE_TO_ORDER_TERMS_KEY,
  MADE_TO_ORDER_TERMS_TEXT,
  MADE_TO_ORDER_TERMS_VERSION,
  madeToOrderTermsRecord,
  needsMadeToOrderTerms,
  readMadeToOrderTerms,
} from "../../../../../lib/made-to-order-terms"

async function loadCart(req: MedusaRequest) {
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "cart",
    fields: ["id", "completed_at", "metadata", "items.id", "items.metadata"],
    filters: { id: req.params.id },
  })
  const cart = data?.[0]
  if (!cart) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Cart not found")
  return cart
}

const view = (cart: any) => {
  const record = readMadeToOrderTerms(cart.metadata)
  return {
    required: needsMadeToOrderTerms(cart.items),
    accepted: Boolean(record && record.version === MADE_TO_ORDER_TERMS_VERSION),
    accepted_at: record?.accepted_at ?? null,
    version: MADE_TO_ORDER_TERMS_VERSION,
    text: MADE_TO_ORDER_TERMS_TEXT,
  }
}

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const cart = await loadCart(req)
  res.json({ made_to_order_terms: view(cart) })
}

export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const body = ((req as any).validatedBody || req.body || {}) as { accepted?: boolean }
  if (body.accepted !== true) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Tick the box to accept the made-to-order terms.")
  }
  const cart = await loadCart(req)
  if (cart.completed_at) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This cart is already an order.")
  }
  const cartModule: any = req.scope.resolve(Modules.CART)
  const metadata = { ...((cart.metadata as any) || {}), [MADE_TO_ORDER_TERMS_KEY]: madeToOrderTermsRecord(new Date()) }
  await cartModule.updateCarts(cart.id, { metadata })
  res.json({ made_to_order_terms: view({ ...cart, metadata }) })
}
