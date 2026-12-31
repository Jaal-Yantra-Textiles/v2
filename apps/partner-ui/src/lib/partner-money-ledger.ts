import type { PartnerCredit, PartnerFee } from "../hooks/api/partner-money-ledger"

/** What is still open, one figure per currency: rupees and dollars are never added together. */
export const openCreditTotals = (credits: PartnerCredit[]): Array<{ currency: string; amount: number }> => {
  const totals = new Map<string, number>()
  for (const c of credits) {
    if (c.status !== "Open") continue
    const currency = (c.currency_code || "inr").toLowerCase()
    totals.set(currency, (totals.get(currency) ?? 0) + (Number(c.amount) || 0))
  }
  return [...totals].map(([currency, amount]) => ({ currency, amount: Math.round(amount * 100) / 100 }))
}

/** 200 → "2%", 250 → "2.5%". */
export const bpsLabel = (bps: number): string => `${Number((bps / 100).toFixed(2))}%`

/** The parts of one fee, as charged. A single-rate fee is one part; its rate is a sum of money when flat. */
export const feeParts = (
  fee: PartnerFee
): Array<{ kind: "gateway" | "commission"; rate: string | null; amount: number }> => {
  if (fee.fee_type === "retail_split") {
    return [
      { kind: "gateway" as const, bps: fee.payment_gateway_bps, amount: fee.payment_gateway_amount },
      { kind: "commission" as const, bps: fee.commission_bps, amount: fee.commission_amount },
    ]
      .filter((p) => p.amount != null && Number(p.amount) !== 0)
      .map((p) => ({ kind: p.kind, rate: p.bps ? bpsLabel(p.bps) : null, amount: Number(p.amount) }))
  }
  return [
    {
      kind: "commission",
      rate: fee.fee_basis === "percentage" ? bpsLabel(Number(fee.fee_rate)) : null,
      amount: Number(fee.fee_amount),
    },
  ]
}
