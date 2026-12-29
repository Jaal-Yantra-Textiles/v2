import type { MakerStockOrder, StockAddress } from "../hooks/api/maker-stock-orders"

/** Where a stock order stands, in one word the buyer knows. */
export type StockStep = "needs_money" | "pay_maker" | "with_maker" | "packed" | "on_the_way" | "delivered" | "returned" | "declined" | "cancelled"

export const stockStep = (o: Pick<MakerStockOrder, "status" | "maker_paid_by" | "maker_paid_confirmed_at" | "declined_at">): StockStep => {
  if (o.status === "canceled") return o.declined_at ? "declined" : "cancelled"
  if (o.status === "awaiting_funds") return "needs_money"
  if (o.status === "label_booked") return "packed"
  if (o.status === "shipped") return "on_the_way"
  if (o.status === "delivered") return "delivered"
  if (o.status === "returned") return "returned"
  return o.maker_paid_by === "partner" && !o.maker_paid_confirmed_at ? "pay_maker" : "with_maker"
}

/** Until the maker books the courier. The server decides again. */
export const canCancelStock = (o: Pick<MakerStockOrder, "status">): boolean =>
  ["awaiting_funds", "released", "accepted"].includes(o.status)

const NEEDED = ["name", "phone", "address_1", "city", "state", "pincode"] as const

/** The first field still missing or too short for the server; null when the address is complete. */
export const addressGap = (a: StockAddress): (typeof NEEDED)[number] | null =>
  NEEDED.find((k) => a[k].trim().length < (k === "phone" ? 5 : k === "pincode" ? 3 : 1)) ?? null

/** Whole pieces, 1 to 10,000; 0 when it is not a count yet. */
export const stockQuantity = (value: string): number => {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 && n <= 10_000 ? n : 0
}
