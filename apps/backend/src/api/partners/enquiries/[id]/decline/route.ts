import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import {
  buildEnquiryView,
  retrieveEnquiryForPartner,
} from "../../../../../modules/partner-quote/lib/enquiry-view"
import { afterEnquiryDecline } from "../../../../../lib/buying-requests/deposit"
import { declineQuoteEnquiryWorkflow } from "../../../../../workflows/partner-quote/quote-enquiry"
import { getPartnerFromAuthContext } from "../../../helpers"

/** An invited supplier says no (#2856). Only while still `invited`. */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner not found")

  await declineQuoteEnquiryWorkflow(req.scope).run({
    input: { id: req.params.id, partner_id: partner.id },
  })
  // A buyer who paid a deposit gets it back (#2984).
  await afterEnquiryDecline(req.scope, req.params.id)
  const found = await retrieveEnquiryForPartner(req.scope, req.params.id, partner.id)
  if (!found) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Enquiry not found")
  const enquiry = await buildEnquiryView(req.scope, found.row, found.role, partner.id)
  res.json({ enquiry })
}
