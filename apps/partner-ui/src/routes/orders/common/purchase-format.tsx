import { Badge } from "@medusajs/ui"

import type { Purchase } from "../../../hooks/api/partner-purchases"

/** #2732 — shared display helpers for a producer's purchases. */
export const formatMoney = (amount: number, currency: string) => {
  const code = (currency || "inr").toUpperCase()
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency: code, maximumFractionDigits: 2 }).format(
      Number(amount) || 0
    )
  } catch {
    return `${code} ${(Number(amount) || 0).toFixed(2)}`
  }
}

/** "Supplier's price ₹4,800.00 + JYT fee (10%) ₹480.00": how a purchase's total is made up. */
export const feeLine = (supplierPrice: number, fee: { percent: number; amount: number }, currency: string) =>
  `Supplier's price ${formatMoney(supplierPrice, currency)} + JYT fee (${fee.percent}%) ${formatMoney(fee.amount, currency)}`

export const formatQty = (n: number) => String(Math.round((Number(n) || 0) * 1000) / 1000)

/**
 * The status a buyer cares about. A purchase is created Pending and is only
 * sent to the supplier once paid, so Pending reads as "waiting for payment".
 */
export const purchaseStatusBadge = (p: Purchase) => {
  const ordered = p.lines.reduce((s, l) => s + (Number(l.quantity) || 0), 0)
  const received = p.lines.reduce((s, l) => s + (Number(l.received) || 0), 0)
  if (p.status === "Cancelled") return <Badge color="red" size="2xsmall">Cancelled</Badge>
  if (ordered > 0 && received >= ordered) return <Badge color="green" size="2xsmall">Received</Badge>
  if (received > 0) return <Badge color="orange" size="2xsmall">Partly received</Badge>
  const paidLabel = p.bill?.status === "paid" ? "Paid" : p.bill?.status === "deposit_paid" ? "Deposit paid" : null
  if (paidLabel && p.sent_to_supplier) return <Badge color="blue" size="2xsmall">{paidLabel} · with supplier</Badge>
  if (paidLabel) return <Badge color="orange" size="2xsmall">{paidLabel} · sending to supplier</Badge>
  if (p.status === "Pending") return <Badge color="grey" size="2xsmall">Waiting for payment</Badge>
  return <Badge color="blue" size="2xsmall">{p.status}</Badge>
}
