/** What the server says this supplier may ask for now (GET /partners/inventory-orders/:id `ask_payment`). */
export type AskPayment = {
  /** Null: the order has no price to limit by. */
  allowed_now: number | null
  /** Already asked for or paid, through a payout or directly. */
  used: number
  /** Why nothing may be asked for; null while something may. */
  reason: "awaiting_receipt" | "awaiting_quality_check" | "quality_failed" | "all_asked" | "settled" | null
}

/**
 * The form's starting amount and limit. Never worked out here: with no figure
 * from the server there is no limit shown, and the server still decides.
 */
export const askPaymentState = (
  order: { total_price?: number | string | null; ask_payment?: AskPayment | null } | null | undefined
) => {
  const max = order?.ask_payment?.allowed_now ?? null
  return {
    max,
    used: order?.ask_payment?.used ?? 0,
    reason: order?.ask_payment?.reason ?? "awaiting_receipt",
    prefill: max != null ? String(max) : order?.total_price != null ? String(order.total_price) : "",
  }
}
