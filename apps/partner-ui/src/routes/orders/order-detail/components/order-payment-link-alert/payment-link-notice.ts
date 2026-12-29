import type { AdminOrder } from "@medusajs/types"

type Collection = {
  status?: string
  metadata?: {
    payment_link?: { emailed?: boolean; at?: string } | null
    payment_link_replaced?: { at?: string; new_link?: string } | null
    payment_link_late?: { amount?: number; at?: string } | null
  } | null
}

export type PaymentLinkNotice =
  | { kind: "not_sent"; owed: number }
  | { kind: "late"; paid: number; owed: number }

/**
 * What the partner must know about this order's payment link after an edit:
 * the new link did not go out, or money came in on the old one. Null when
 * there is nothing to say.
 */
export const paymentLinkNotice = (
  order: Pick<AdminOrder, "status" | "summary"> & { payment_collections?: unknown }
): PaymentLinkNotice | null => {
  if (order.status === "canceled") {
    return null
  }
  const collections = (order.payment_collections ?? []) as Collection[]
  const owed = Number(order.summary?.pending_difference ?? 0)
  const open = collections.filter(
    (c) => c.status === "not_paid" || c.status === "awaiting"
  )
  const emailed = open.some((c) => c.metadata?.payment_link?.emailed)
  const failed =
    collections.some(
      (c) => c.metadata?.payment_link_replaced?.new_link === "not_sent"
    ) && !emailed

  if (owed > 0.005 && failed) {
    return { kind: "not_sent", owed }
  }
  const late = collections.find((c) => c.metadata?.payment_link_late)?.metadata
    ?.payment_link_late
  if (late && Math.abs(owed) > 0.005) {
    return { kind: "late", paid: Number(late.amount), owed }
  }
  return null
}
