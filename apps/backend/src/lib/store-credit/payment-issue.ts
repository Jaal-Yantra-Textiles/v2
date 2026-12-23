import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { takenPaymentsOf, type TakenPayment } from "./rules"

/**
 * Money taken, order refused (S4).
 *
 * With a payment link, a QR or a PayU redirect the buyer pays BEFORE the cart
 * is placed. If the last store-credit check then refuses the cart (the credit
 * expired, was cancelled, or was spent on another order in between), the
 * buyer's money is with us and no order says so.
 *
 * Same treatment as `recordPayuPaymentIssue` (#2572): logged at error, written
 * on the cart (`metadata.store_credit_payment_issues`, so it can be found
 * later), and posted to the admin feed. A human refunds or re-places the
 * order; nothing here refunds on its own. Never throws.
 */
export const STORE_CREDIT_PAYMENT_ISSUES_KEY = "store_credit_payment_issues"

export type StoreCreditPaymentIssue = { at: string; reason: string; payments: TakenPayment[] }

export async function recordStoreCreditRefusal(container: any, cartId: string, reason: string): Promise<TakenPayment[]> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "cart",
      fields: [
        "id",
        "metadata",
        "currency_code",
        "payment_collection.payment_sessions.id",
        "payment_collection.payment_sessions.provider_id",
        "payment_collection.payment_sessions.status",
        "payment_collection.payment_sessions.amount",
        "payment_collection.payment_sessions.data",
      ],
      filters: { id: cartId },
    })
    const cart = data?.[0]
    const taken = takenPaymentsOf(cart?.payment_collection?.payment_sessions ?? [])
    if (!taken.length) return []

    const currency = String(cart?.currency_code ?? "").toUpperCase()
    const what = taken
      .map((t) => `${currency} ${t.amount.toFixed(2)} via ${t.provider_id}${t.reference ? ` (ref ${t.reference})` : ""}`)
      .join(", ")
    const message =
      `Cart ${cartId} was PAID (${what}) but the order was not placed, because the store credit on it was refused: ` +
      `${reason} Refund the buyer, or take the credit off the cart and place the order by hand.`
    logger?.error?.(`[store-credit payment issue] ${message}`)

    try {
      const existing: StoreCreditPaymentIssue[] = Array.isArray(cart?.metadata?.[STORE_CREDIT_PAYMENT_ISSUES_KEY])
        ? cart.metadata[STORE_CREDIT_PAYMENT_ISSUES_KEY]
        : []
      const key = (i: StoreCreditPaymentIssue) => `${i.reason}|${(i.payments || []).map((p) => p.reference).join(",")}`
      const issue: StoreCreditPaymentIssue = { at: new Date().toISOString(), reason, payments: taken }
      // A retried completion must not stack the same issue twice.
      if (!existing.some((e) => key(e) === key(issue))) {
        await container.resolve(Modules.CART).updateCarts(cartId, {
          metadata: { ...(cart?.metadata ?? {}), [STORE_CREDIT_PAYMENT_ISSUES_KEY]: [...existing, issue] },
        })
        await container.resolve(Modules.NOTIFICATION).createNotifications([
          {
            to: "",
            channel: "feed",
            template: "admin-ui",
            data: { title: "Payment taken, order not placed (store credit)", description: message },
          },
        ])
      }
    } catch (e: any) {
      logger?.error?.(`[store-credit payment issue] could not record on cart ${cartId}: ${e?.message ?? e}`)
    }
    return taken
  } catch (e: any) {
    logger?.error?.(`[store-credit payment issue] could not check cart ${cartId}: ${e?.message ?? e}`)
    return []
  }
}
