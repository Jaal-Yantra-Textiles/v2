import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { mailPartnerBill } from "../../../../../../../lib/partner-bill-payment"
import { PARTNER_BILLING_MODULE } from "../../../../../../../modules/partner_billing"

/**
 * POST /admin/partners/:id/billing/:billId/send — email the bill (and its
 * PayU link) to the partner now. Sends the stage the bill is at; a bill
 * already mailed at that stage is sent again as "issued" (a resend).
 * `{ "preview": true }` builds the email and sends nothing.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const billing: any = req.scope.resolve(PARTNER_BILLING_MODULE)
  const bill = await billing.retrievePartnerBill(String(req.params.billId)).catch(() => null)
  if (!bill || bill.partner_id !== String(req.params.id)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Bill not found for this partner")
  }
  if (bill.status === "void") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This bill is void")
  const preview = (req.body as any)?.preview === true
  let r = await mailPartnerBill(req.scope, bill.id, { dryRun: preview })
  if (!r.sent && (r.reason === "already mailed" || r.reason === "nothing due")) {
    r = await mailPartnerBill(req.scope, bill.id, {
      dryRun: preview,
      force: bill.status === "paid" ? "paid_statement" : "issued",
    })
  }
  res.json({ result: r })
}
