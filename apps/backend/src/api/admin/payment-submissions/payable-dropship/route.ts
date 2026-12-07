import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { listPayableDropshipShipments } from "../../../../lib/dropship-supplier-pay"

/**
 * GET /admin/payment-submissions/payable-dropship?partner_id=
 *
 * #2732 — drop-ship orders this SUPPLIER partner has shipped and we still owe
 * them for. Each row's `payable` is what a payout line with
 * `dropship_lines: [{ order_id }]` bills by default.
 *
 * `include_paid=true` also returns orders already fully on payouts.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const q: any = { ...(req.query as any), ...((req.validatedQuery as any) || {}) }
  const partnerId = String(q.partner_id ?? "").trim()
  if (!partnerId) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "partner_id is required")
  }
  const includePaid = String(q.include_paid ?? "").toLowerCase() === "true"

  const payable_dropship = await listPayableDropshipShipments(req.scope, partnerId, { includePaid })
  const total_payable = Math.round(payable_dropship.reduce((s, r) => s + r.payable, 0) * 100) / 100

  return res.status(200).json({
    payable_dropship,
    count: payable_dropship.length,
    total_payable,
    currency: "inr",
  })
}
