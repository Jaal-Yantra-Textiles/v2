import type { OrderPayout } from "../hooks/api/partner-order-fee"

type RowKey = "goods" | "maker_pay" | "refunded" | "fee" | "shipping" | "store_credit"

/** The lines behind the total: only the ones that apply, none when JYT pays nothing. */
export const payoutRows = (p: OrderPayout): Array<{ key: RowKey; amount: number }> => {
  if (p.state === "cancelled" || p.state === "seller_collected") return []
  return (["goods", "maker_pay", "refunded", "fee", "shipping", "store_credit"] as const)
    .map((key) => ({ key, amount: p[key] }))
    .filter((r) => r.key === "goods" || r.amount > 0)
}

export type PayoutNote =
  | "cancelled" | "own" | "recover" | "paid" | "part_paid" | "awaiting_delivery" | "return_window" | "check_payment" | "ready"

/** The one thing to know about it. Money to give back comes before anything else. */
export const payoutNote = (p: OrderPayout): PayoutNote => {
  if (p.to_recover > 0) return "recover"
  if (p.state === "cancelled") return "cancelled"
  if (p.state === "seller_collected") return "own"
  if (p.paid_earlier || (p.paid > 0 && p.paid >= p.amount)) return "paid"
  if (p.paid > 0) return "part_paid"
  return p.state === "payable" ? "ready" : p.state
}
