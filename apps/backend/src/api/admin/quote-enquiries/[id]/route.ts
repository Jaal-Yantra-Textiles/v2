import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import {
  buildEnquiryView,
  retrieveEnquiryRow,
} from "../../../../modules/partner-quote/lib/enquiry-view"
import { reviewEnquiryDeposit } from "../../../../lib/buying-requests/deposit"
import { notifySuppliersOfEnquiry } from "../../../../lib/enquiry-supplier-notice"
import { updateQuoteEnquiryWorkflow } from "../../../../workflows/partner-quote/quote-enquiry"
import type { AdminUpdateQuoteEnquiryReqType } from "../validators"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const row = await retrieveEnquiryRow(req.scope, req.params.id)
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Enquiry not found")
  const enquiry = await buildEnquiryView(req.scope, row, "admin")
  res.json({ enquiry })
}

/**
 * Partial update. `supplier_partner_ids` REPLACES the set: new ids are invited;
 * a dropped id is removed only while still invited with no quote.
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<AdminUpdateQuoteEnquiryReqType>,
  res: MedusaResponse
) => {
  const { result } = await updateQuoteEnquiryWorkflow(req.scope).run({
    input: {
      ...req.validatedBody,
      id: req.params.id,
      actor: { type: "admin", id: req.auth_context?.actor_id ?? null },
    },
  })
  // Closed or cancelled with no quote sent: the buyer's deposit goes back.
  await reviewEnquiryDeposit(req.scope, req.params.id)
  // Email only the suppliers this edit newly invited (#2856). Never fails the request.
  const notified = await notifySuppliersOfEnquiry(req.scope, {
    enquiryId: req.params.id,
    supplierPartnerIds: (result as any)?.suppliers?.created ?? [],
  })
  const row = await retrieveEnquiryRow(req.scope, req.params.id)
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Enquiry not found")
  const enquiry = await buildEnquiryView(req.scope, row, "admin")
  res.json({ enquiry, notified })
}
