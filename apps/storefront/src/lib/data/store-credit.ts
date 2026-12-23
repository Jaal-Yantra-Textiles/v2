"use server"

import { sdk } from "@lib/config"
import { serializeMedusaError } from "@lib/util/medusa-error"
import type { AccountCredits, CartCreditView } from "@lib/util/store-credit"
import { revalidateTag } from "next/cache"
import { getAuthHeaders, getCacheTag, getCartId } from "./cookies"

/**
 * Store credit for the signed-in customer.
 *
 * Every route here needs a signed-in customer, so each read returns null for
 * a guest (or on any failure) instead of throwing: this decorates the checkout
 * and the account page, and neither may break because a credit lookup did.
 */

type AuthHeaders = { authorization?: string }

const authHeaders = async (): Promise<AuthHeaders> => ({ ...(await getAuthHeaders()) })

const signedIn = (headers: AuthHeaders) => !!headers.authorization

/** Everything the customer has been given, and what is left of each. */
export async function retrieveStoreCredits(): Promise<AccountCredits | null> {
  const headers = await authHeaders()
  if (!signedIn(headers)) return null

  return sdk.client
    .fetch<AccountCredits>(`/store/credits`, {
      method: "GET",
      headers,
      // A balance changes when an order is placed elsewhere; never serve an old one.
      cache: "no-store",
    })
    .then((res) => ({
      store_credits: res?.store_credits ?? [],
      balances: res?.balances ?? [],
      // False = signed in by password: the page asks for a code sign-in.
      email_verified: res?.email_verified,
    }))
    .catch(() => null)
}

/** What credit the customer can use on this cart, and what is on it now. */
export async function retrieveCartStoreCredit(
  cartId?: string
): Promise<CartCreditView | null> {
  const id = cartId || (await getCartId())
  const headers = await authHeaders()
  if (!id || !signedIn(headers)) return null

  return sdk.client
    .fetch<{ store_credit: CartCreditView }>(`/store/carts/${id}/credits`, {
      method: "GET",
      headers,
      // Never cached: it must match the cart the page has just re-read.
      cache: "no-store",
    })
    .then((res) => res?.store_credit ?? null)
    .catch(() => null)
}

export type StoreCreditResult =
  | { ok: true; store_credit: CartCreditView }
  | { ok: false; error: string }

const revalidateCart = async () => {
  // Credit changes the cart total, and with it the shipping prices a
  // free-over-X rule may give, exactly as a promotion does.
  for (const tag of ["carts", "fulfillment"]) {
    const cacheTag = await getCacheTag(tag)
    // One argument, as everywhere in `lib/data`: expire now, not "serve the
    // old cart once more".
    if (cacheTag) (revalidateTag as (tag: string) => void)(cacheTag)
  }
}

const failure = (err: unknown, fallback: string): StoreCreditResult => {
  const message = serializeMedusaError(err).message
  return { ok: false, error: message && message !== "An error occurred" ? message : fallback }
}

/**
 * Use store credit on the cart: `amount`, or as much as the order allows when
 * omitted. Replaces any store credit already on it.
 *
 * Nothing is spent here. The credit is only taken when the order is placed.
 *
 * The backend clears the cart's payment session and resets the amount to
 * collect; the payment step opens a fresh session for what is left to pay.
 *
 * Returns the outcome instead of throwing: a thrown server-action error
 * reaches the browser with its message removed in production, and the
 * message ("This credit is for a different store.") is the whole point.
 */
export async function applyStoreCredit(
  amount?: number | null
): Promise<StoreCreditResult> {
  const cartId = await getCartId()
  const headers = await authHeaders()
  if (!cartId) return { ok: false, error: "Your bag is empty." }
  if (!signedIn(headers)) return { ok: false, error: "Sign in to use your store credit." }

  try {
    // A cart started before signing in is not the customer's yet, and credit
    // only goes on the customer's own cart. Make it theirs first (the same
    // call sign-in makes).
    const before = await sdk.client.fetch<{ store_credit: CartCreditView }>(
      `/store/carts/${cartId}/credits`,
      { method: "GET", headers, cache: "no-store" }
    )
    if (before?.store_credit && !before.store_credit.cart_is_yours) {
      await sdk.store.cart.transferCart(cartId, {}, headers)
    }

    const res = await sdk.client.fetch<{ store_credit: CartCreditView }>(
      `/store/carts/${cartId}/credits`,
      {
        method: "POST",
        headers,
        body: amount != null ? { amount } : {},
      }
    )
    await revalidateCart()
    return { ok: true, store_credit: res.store_credit }
  } catch (err) {
    // The cart may have changed even though the answer is a refusal.
    await revalidateCart()
    return failure(err, "We could not use your store credit. Please try again.")
  }
}

/** Take all store credit off the cart. Nothing was spent, so nothing is given back. */
export async function removeStoreCredit(): Promise<StoreCreditResult> {
  const cartId = await getCartId()
  const headers = await authHeaders()
  if (!cartId) return { ok: false, error: "Your bag is empty." }
  if (!signedIn(headers)) return { ok: false, error: "Sign in to change your store credit." }

  try {
    const res = await sdk.client.fetch<{ store_credit: CartCreditView }>(
      `/store/carts/${cartId}/credits`,
      { method: "DELETE", headers }
    )
    await revalidateCart()
    return { ok: true, store_credit: res.store_credit }
  } catch (err) {
    await revalidateCart()
    return failure(err, "We could not remove your store credit. Please try again.")
  }
}
