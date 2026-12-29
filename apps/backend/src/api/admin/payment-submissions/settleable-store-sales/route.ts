import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { listStoreSaleSettlements } from "../../../../lib/seller-store-settlement"

/**
 * GET /admin/payment-submissions/settleable-store-sales?partner_id=
 *
 * Sales on this SELLER's own store that JYT's gateway collected, with the
 * seller's share. Payable 7 days after full delivery; each row's `payable` is
 * what a payout line with `store_sale_lines: [{ order_id }]` bills by default.
 *
 * `include_pending=true` adds sales still awaiting delivery, inside the return
 * window, or paid into the seller's own account; `include_paid=true` adds
 * fully paid ones. A `check_payment` sale (cash at the seller's pickup point
 * that nobody has placed) is always listed: see POST /admin/orders/:id/cash-holder.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const q: any = { ...(req.query as any), ...((req.validatedQuery as any) || {}) }
  const partnerId = String(q.partner_id ?? "").trim()
  if (!partnerId) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "partner_id is required")
  }
  const flag = (v: unknown) => String(v ?? "").toLowerCase() === "true"

  const store_sales = await listStoreSaleSettlements(req.scope, partnerId, {
    includePending: flag(q.include_pending),
    includePaid: flag(q.include_paid),
  })
  const total_payable = Math.round(store_sales.reduce((s, r) => s + r.payable, 0) * 100) / 100

  return res.status(200).json({
    store_sales,
    count: store_sales.length,
    total_payable,
    currency: "inr",
  })
}
