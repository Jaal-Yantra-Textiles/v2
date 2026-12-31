import { Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

/**
 * What an order's payment collection remembers about its payment link. Whether
 * a link still works is the collection's own `status`; these only say who was
 * told what, for the partner and staff to read.
 */

/** The link was shared: emailed, or made for the partner to pass on. */
export const PAYMENT_LINK_KEY = "payment_link"
export type SentLink = {
  amount: number
  at: string
  emailed: boolean
  /** Why the email did not go out. */
  error?: string
}

/** The link was closed because the amount changed. */
export const PAYMENT_LINK_REPLACED_KEY = "payment_link_replaced"
export type ReplacedLink = {
  at: string
  reason: string
  new_link: "pending" | "sent" | "not_sent" | "nothing_owed" | "none"
}

/** Money that arrived on a closed link. */
export const PAYMENT_LINK_LATE_KEY = "payment_link_late"

/** Statuses of a collection that can still take a payment. */
export const OPEN_COLLECTION = new Set(["not_paid", "awaiting"])

export const sameMoney = (a: number, b: number): boolean => Math.abs(a - b) < 0.005

/**
 * One change to an order's payment link at a time: an edit, a late payment and
 * a "send link" click must not each mint their own.
 */
export const withOrderLinkLock = <T>(container: MedusaContainer, orderId: string, run: () => Promise<T>): Promise<T> => {
  const locking: any = container.resolve(Modules.LOCKING)
  return locking.execute(`order-payment-link:${orderId}`, run, { timeout: 60 })
}
