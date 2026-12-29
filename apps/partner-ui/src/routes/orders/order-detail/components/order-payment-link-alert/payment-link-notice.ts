import type { AdminOrder } from "@medusajs/types"

type Collection = {
  status?: string
  payments?: Array<{ captured_at?: unknown; canceled_at?: unknown }> | null
  metadata?: {
    payment_link?: { emailed?: boolean; error?: string; at?: string } | null
    payment_link_replaced?: { at?: string; new_link?: string } | null
    payment_link_late?: { amount?: number; at?: string } | null
  } | null
}

export type PaymentLinkNotice =
  | { kind: "not_sent"; owed: number }
  | { kind: "late"; paid: number; owed: number }
  | { kind: "to_pay"; paid: number; owed: number }

/**
 * What the partner must know about what the buyer still owes: a new link did
 * not go out, money came in on an old one, or a paid order now costs more and
 * nobody has asked the buyer for the rest. Null when there is nothing to say.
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
  const payments = collections
    .flatMap((c) => c.payments ?? [])
    .filter((p) => p && !p.canceled_at)
  const allTaken =
    payments.length > 0 && payments.every((p) => Boolean(p.captured_at))
  const linkOut = open.some(
    (c) => c.metadata?.payment_link && !c.metadata.payment_link.error
  )
  if (owed > 0.005 && allTaken && !linkOut) {
    return {
      kind: "to_pay",
      paid: Number(order.summary?.paid_total ?? 0),
      owed,
    }
  }
  const late = collections.find((c) => c.metadata?.payment_link_late)?.metadata
    ?.payment_link_late
  if (late && Math.abs(owed) > 0.005) {
    return { kind: "late", paid: Number(late.amount), owed }
  }
  return null
}
