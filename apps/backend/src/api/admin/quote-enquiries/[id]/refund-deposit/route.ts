import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { refundDepositByStaff } from "../../../../../lib/buying-requests/deposit"
import { buildEnquiryView, retrieveEnquiryRow } from "../../../../../modules/partner-quote/lib/enquiry-view"

/**
 * POST /admin/quote-enquiries/:id/refund-deposit (#2984)
 *
 * Staff return a buyer's deposit by hand: they were quoted and did not buy, or
 * the refund kept failing. Real money, through the payment provider.
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  await refundDepositByStaff(req.scope, req.params.id)
  const row = await retrieveEnquiryRow(req.scope, req.params.id)
  res.json({ enquiry: await buildEnquiryView(req.scope, row!, "admin") })
}
