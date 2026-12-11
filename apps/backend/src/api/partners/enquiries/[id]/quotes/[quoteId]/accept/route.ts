import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { PARTNER_QUOTE_MODULE } from "../../../../../../../modules/partner-quote"
import { enquiryAcceptProblem } from "../../../../../../../modules/partner-quote/lib/enquiry"
import { retrieveEnquiryRow } from "../../../../../../../modules/partner-quote/lib/enquiry-view"
import { resolveCartCheckoutLink } from "../../../../../../../lib/carts/resolve-cart-link"
import { acceptQuoteWorkflow } from "../../../../../../../workflows/partner-quote/accept-quote"
import { getPartnerFromAuthContext } from "../../../../../helpers"
import type { PartnerAcceptEnquiryQuoteReqType } from "../../../../validators"

/**
 * The producer accepts a supplier's quote on their enquiry (#2856).
 *
 * Runs the SAME `acceptQuoteWorkflow` the public quote page runs, with the same
 * two fixed choices: no dialled basket (the producer takes the quoted lines)
 * and no tax divergence — that escape hatch belongs to the seller, never to the
 * party being charged.
 *
 * 🔴 Ownership: the enquiry must be the caller's, and the quote must answer
 * THIS enquiry and have been made FOR the caller. Any miss is a 404.
 *
 * `checkout_url` is where the public page sends a buyer after accepting: the
 * supplier storefront's `/<country>/checkout/cart/<cart_id>`, which adopts the
 * cart into a cookie and redirects to `/checkout?step=address`. Resolved by the
 * same helper the design-order links use; null if it could not be built.
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerAcceptEnquiryQuoteReqType>,
  res: MedusaResponse
) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner not found")

  const service: any = req.scope.resolve(PARTNER_QUOTE_MODULE)
  const enquiry = await retrieveEnquiryRow(req.scope, req.params.id)
  const quote = await service.retrievePartnerQuote(req.params.quoteId).catch(() => null)

  const problem = enquiryAcceptProblem(enquiry, quote, partner.id)
  if (problem === "not_found") {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Quote not found")
  }
  if (problem) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, problem)

  const { result } = await acceptQuoteWorkflow(req.scope).run({
    input: {
      // From the checked row, never from the body.
      quote_id: quote.id,
      shipping_address: req.validatedBody?.shipping_address ?? null,
      dialled_lines: null,
      allow_tax_divergence: false,
    },
  })

  let checkout_url: string | null = null
  if ((result as any)?.cart_id) {
    const { link } = await resolveCartCheckoutLink(req.scope, (result as any).cart_id)
    checkout_url = (link as any)?.url ?? null
  }

  res.status(201).json({ acceptance: result, checkout_url })
}
