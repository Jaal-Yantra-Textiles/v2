import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import {
  buildEnquiryView,
  retrieveEnquiryForPartner,
} from "../../../../modules/partner-quote/lib/enquiry-view"
import { updateQuoteEnquiryWorkflow } from "../../../../workflows/partner-quote/quote-enquiry"
import { getPartnerFromAuthContext } from "../../helpers"
import type { PartnerUpdateEnquiryReqType } from "../validators"

const requirePartner = async (req: AuthenticatedMedusaRequest) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner not found")
  return partner
}

/** 404 unless the caller is the producer or one of the invited suppliers. */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await requirePartner(req)
  const found = await retrieveEnquiryForPartner(req.scope, req.params.id, partner.id)
  if (!found) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Enquiry not found")
  const enquiry = await buildEnquiryView(req.scope, found.row, found.role, partner.id)
  res.json({ enquiry, role: found.role })
}

/** The producer edits the wording of their own OPEN enquiry. */
export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerUpdateEnquiryReqType>,
  res: MedusaResponse
) => {
  const partner = await requirePartner(req)
  await updateQuoteEnquiryWorkflow(req.scope).run({
    input: {
      ...req.validatedBody,
      id: req.params.id,
      actor: { type: "partner", partner_id: partner.id },
    },
  })
  const found = await retrieveEnquiryForPartner(req.scope, req.params.id, partner.id)
  if (!found) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Enquiry not found")
  const enquiry = await buildEnquiryView(req.scope, found.row, found.role, partner.id)
  res.json({ enquiry })
}
