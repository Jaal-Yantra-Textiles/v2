"use server"

import { sdk } from "@lib/config"
import { classifyPrepareFailure } from "@lib/util/payment-collection-error"

import type { PreparedPaymentCollection } from "./payment-collections"

/**
 * The buyer-facing view of an order's BALANCE (the second part of a deposit
 * order), keyed by the payment schedule id in the link we email.
 *
 * Backend: `POST /store/payment-schedules/:id/prepare-balance`, the shop-side
 * twin of the old `v3.jaalyantra.com/stripe/pay/balance/:id` page. Same
 * collection, same Stripe session.
 */
export type PreparedBalance = {
  state: "pay" | "paid" | "waived" | "not_due" | "unavailable"
  balance: {
    schedule_id: string
    status: string | null
    amount: number
    deposit_amount: number
    total_due: number
    currency_code: string | null
  }
  payment_session: {
    id: string
    provider_id: string
    client_secret: string
    /** Set for a Stripe Connect direct charge (the partner's account). */
    connect_account_id?: string | null
  } | null
  order: PreparedPaymentCollection["order"]
}

export type PreparedBalanceResult =
  | { state: "ok"; prepared: PreparedBalance }
  | { state: "not_found" }
  | { state: "unavailable" }

/**
 * POST and no-store: the backend may mint a Stripe PaymentIntent, and a cached
 * "unpaid" page invites a second payment. Never throws; a 404 is the link's
 * fault, anything else is ours (see classifyPrepareFailure).
 */
export async function prepareBalance(id: string): Promise<PreparedBalanceResult> {
  try {
    const prepared = await sdk.client.fetch<PreparedBalance>(
      `/store/payment-schedules/${encodeURIComponent(id)}/prepare-balance`,
      { method: "POST", cache: "no-store" }
    )
    return { state: "ok", prepared }
  } catch (error) {
    const state = classifyPrepareFailure(error)
    if (state === "unavailable") {
      console.error(
        "[balance] prepare failed for %s — treating as UNAVAILABLE (ours, not the buyer's):",
        id,
        error
      )
    }
    return { state }
  }
}
