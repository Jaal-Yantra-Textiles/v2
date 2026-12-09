import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { markPartnerBillPaid } from "../../../../../../../lib/partner-bill-payment"
import { PARTNER_BILLING_MODULE } from "../../../../../../../modules/partner_billing"

/**
 * POST /admin/partners/:id/billing/:billId/mark-paid — the partner paid this
 * bill outside PayU (bank transfer, UPI to our account). `reference` (UTR or
 * similar) is required. Completes the plan renewals on it and switches a
 * paused plan back on. Sends nothing.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const reference = String((req.body as any)?.reference ?? "").trim()
  if (!reference) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "reference is required (UTR / transaction id)")
  }
  const billing: any = req.scope.resolve(PARTNER_BILLING_MODULE)
  const bill = await billing.retrievePartnerBill(String(req.params.billId)).catch(() => null)
  if (!bill || bill.partner_id !== String(req.params.id)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Bill not found for this partner")
  }
  if (bill.status === "void") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This bill is void")
  const r = await markPartnerBillPaid(req.scope, bill.id, reference)
  res.json({ bill: await billing.retrievePartnerBill(bill.id), ...r })
}
