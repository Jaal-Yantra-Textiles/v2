import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { refreshCartPaymentCollection } from "../../../../lib/payments/ensure-cart-collection"
import { completePayuCart } from "../lib/complete-payu-cart"

/**
 * POST /store/payu/complete
 * Called by the storefront after PayU redirects back (success or failure).
 *
 * Success: records PayU's redirect fields on the session (never trusted) and
 * completes the cart through completePayuCart, the path the partner webhook
 * and the reconcile job share.
 * Failure: refreshes payment collection so customer can retry with fresh txnid.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const logger: any = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const {
    cart_id,
    payu_status,
    mihpayid,
    txnid,
    hash,
    amount,
  } = req.body as Record<string, string>

  if (!cart_id) {
    return res.status(400).json({ message: "cart_id is required" })
  }

  // If PayU reported failure, just refresh the payment collection and return
  if (payu_status && payu_status !== "success") {
    logger.info(`[PayU Complete] Payment failed (${payu_status}), refreshing collection for cart ${cart_id}`)
    await refreshPaymentCollection(req, cart_id)
    return res.json({ type: "cart", error: "Payment failed" })
  }

  // One completion path for the buyer's return, the partner webhook and the
  // reconcile job (see completePayuCart). Only this route refreshes.
  try {
    const out = await completePayuCart(req.scope, {
      cart_id,
      source: "Complete",
      redirect: { payu_status, mihpayid, txnid, hash, amount },
    })

    switch (out.kind) {
      case "cart_not_found":
        return res.status(404).json({ message: "Cart not found" })
      case "no_payu_session":
        return res.status(400).json({ message: "No PayU payment session found" })
      case "session_update_failed":
        await refreshPaymentCollection(req, cart_id)
        return res.status(500).json({
          type: "cart",
          message: "Failed to update payment session",
          error: out.error,
        })
      case "order":
        return res.json({ type: "order", order_id: out.order_id })
      case "not_authorized":
      default:
        // No order ID — payment was not authorized. Refresh for retry.
        await refreshPaymentCollection(req, cart_id)
        return res.json({ type: "cart", error: "Payment not authorized" })
    }
  } catch (e: any) {
    logger.error(`[PayU Complete] Cart completion failed: ${e.message}`)
    await refreshPaymentCollection(req, cart_id)
    return res.status(500).json({
      type: "cart",
      message: "Cart completion failed",
      error: e.message,
    })
  }
}

/**
 * Refresh the payment collection — deletes all existing sessions and resets
 * the collection so a new payment session (with a fresh txnid) can be created.
 */
async function refreshPaymentCollection(req: MedusaRequest, cartId: string) {
  const logger: any = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    /**
     * 🔴 NOT core's refresh directly (#1451).
     *
     * `refreshPaymentCollectionForCartWorkflow` resets the collection to
     * `amount: cart.raw_total` whenever it differs from the cart total — which
     * a DEPOSIT does by definition. This route refreshes on four paths, so a
     * buyer retrying a failed deposit payment would silently be asked for the
     * full total instead. `refreshCartPaymentCollection` drops the stale
     * sessions (the part that is actually wanted here) and leaves a deposit
     * amount alone; every other cart still goes through core's workflow.
     */
    const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "cart",
      fields: [
        "id",
        "total",
        "currency_code",
        "payment_collection.id",
        "payment_collection.amount",
        "payment_collection.payment_sessions.id",
      ],
      filters: { id: cartId },
    })
    const cart = data?.[0]
    if (!cart) {
      logger.warn(`[PayU Complete] Cart ${cartId} not found for refresh`)
      return
    }
    const { preserved_deposit } = await refreshCartPaymentCollection(req.scope, cart)
    logger.info(
      `[PayU Complete] Payment collection refreshed for cart ${cartId}` +
        (preserved_deposit ? " (deposit amount preserved)" : "")
    )
  } catch (e: any) {
    logger.error(`[PayU Complete] Failed to refresh payment collection: ${e.message}`)
  }
}
