import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { deletePaymentSessionsWorkflow } from "@medusajs/medusa/core-flows"

/**
 * One design-order cart, one writer at a time.
 *
 * The key is the cart id — the same key `completeCartWorkflow` takes — so a
 * change to what the cart is worth cannot run while a payment is turning that
 * cart into an order, and the other way round. The caller re-reads everything
 * it decides on INSIDE the lock: a check made before it proves nothing.
 */
export const withDesignOrderCartLock = <T>(
  container: MedusaContainer,
  cartId: string,
  work: () => Promise<T>
): Promise<T> =>
  (container.resolve(Modules.LOCKING) as any).execute(cartId, work, { timeout: 30 })

export type CheckoutPaymentRequest = {
  id: string
  payments?: Array<{ id: string }> | null
  payment_sessions?: Array<{
    id: string
    status?: string | null
    provider_id?: string | null
  }> | null
}

export type ClearCheckoutResult =
  | { ok: true; cleared_payment_collection_id: string | null; cleared_session_ids: string[] }
  | { ok: false; reason: "collection_has_payments" | "payment_in_progress"; message: string }

/** PURE: does this open payment request already hold money, or may it? */
export function checkoutHoldsMoney(collection: CheckoutPaymentRequest | null | undefined): boolean {
  if (!collection) return false
  if ((collection.payments ?? []).length) return true
  return (collection.payment_sessions ?? []).some(
    (s) => s?.status === "authorized" || s?.status === "captured"
  )
}

/**
 * Take an UNPAID payment request off a design-order cart, so the next visit to
 * checkout opens one for the cart as it is now.
 *
 * The open sessions are cancelled AT THE PROVIDER first (a Stripe payment the
 * buyer still has open in a tab stops being payable), then the request itself
 * goes. If a session cannot be cancelled the buyer may be paying right now, so
 * nothing is removed and the caller must not change the cart.
 */
export async function clearUnpaidCheckoutCollection(
  container: MedusaContainer,
  cartId: string
): Promise<ClearCheckoutResult> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "cart",
    fields: [
      "id",
      "payment_collection.id",
      "payment_collection.payments.id",
      "payment_collection.payment_sessions.id",
      "payment_collection.payment_sessions.status",
      "payment_collection.payment_sessions.provider_id",
    ],
    filters: { id: cartId },
  })
  const collection: CheckoutPaymentRequest | null = data?.[0]?.payment_collection ?? null
  if (!collection?.id) {
    return { ok: true, cleared_payment_collection_id: null, cleared_session_ids: [] }
  }
  if (checkoutHoldsMoney(collection)) {
    return {
      ok: false,
      reason: "collection_has_payments",
      message:
        "The buyer's checkout already holds a payment against the current total. " +
        "Resolve that payment before changing the price or quantity.",
    }
  }

  const sessionIds = (collection.payment_sessions ?? []).map((s) => s.id).filter(Boolean)
  if (sessionIds.length) {
    try {
      await deletePaymentSessionsWorkflow(container).run({ input: { ids: sessionIds } })
    } catch (e: any) {
      ;(container.resolve(ContainerRegistrationKeys.LOGGER) as any)?.warn?.(
        `[design-order] cart ${cartId}: could not cancel open payment session(s) ${sessionIds.join(", ")}: ${e?.message ?? e}`
      )
      return {
        ok: false,
        reason: "payment_in_progress",
        message:
          "The buyer has a payment open at checkout and it could not be cancelled, so they may be paying right now. " +
          "Nothing was changed. Check whether the payment went through, then try again.",
      }
    }
  }

  const link: any = container.resolve(ContainerRegistrationKeys.LINK)
  await link.dismiss([
    {
      [Modules.CART]: { cart_id: cartId },
      [Modules.PAYMENT]: { payment_collection_id: collection.id },
    },
  ])
  await (container.resolve(Modules.PAYMENT) as any).deletePaymentCollections([collection.id])
  return {
    ok: true,
    cleared_payment_collection_id: collection.id,
    cleared_session_ids: sessionIds,
  }
}
