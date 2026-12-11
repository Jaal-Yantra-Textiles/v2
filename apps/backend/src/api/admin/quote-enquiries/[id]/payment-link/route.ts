import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { sendEnquiryPaymentLink } from "../../../../../lib/enquiry-payment-link"
import type { AdminEnquiryPaymentLinkReqType } from "../../validators"

/**
 * POST /admin/quote-enquiries/:id/payment-link (#2856)
 *
 * The producer accepted a quote from a supplier with no shop of their own.
 * Turn the accepted cart into an order and email the producer the link to pay.
 *
 * `{ preview: true }` writes nothing and returns who gets it and how much.
 * Anything else must carry `confirm: true`: it creates the order and emails
 * the producer, which cannot be recalled.
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<AdminEnquiryPaymentLinkReqType>,
  res: MedusaResponse
) => {
  const body = req.validatedBody ?? ({} as AdminEnquiryPaymentLinkReqType)
  if (!body.preview && !body.confirm) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Sending a payment link creates an order and emails the producer. Run with preview:true first, then pass confirm:true."
    )
  }
  const result = await sendEnquiryPaymentLink(req.scope, {
    enquiry_id: req.params.id,
    quote_id: body.quote_id ?? null,
    preview: Boolean(body.preview),
  })
  res.json({ payment_link: result })
}
