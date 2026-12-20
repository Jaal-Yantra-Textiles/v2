import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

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
 *
 * 🔴 A supplier with NO shop of their own gets NO checkout link (#2856). The
 * helper would fall back to our main storefront, but the cart sits on the
 * supplier's sales channel, which that storefront cannot open: the producer
 * would land on a broken checkout. `payment_via: "jyt_link"` tells the app to
 * say "JYT will email you a payment link"; admin sends it from the enquiry.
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
      // The extras the producer ticked; validated against the quote's offered
      // list inside the workflow (unknown id → 400).
      extras: req.validatedBody?.extras ?? null,
      allow_tax_divergence: false,
    },
  })

  let checkout_url: string | null = null
  let payment_via: "storefront" | "jyt_link" = "jyt_link"
  if ((result as any)?.cart_id) {
    const { link } = await resolveCartCheckoutLink(req.scope, (result as any).cart_id)
    if (link?.host_source === "partner" && link.url) {
      checkout_url = link.url
      payment_via = "storefront"
    }
  }

  // Fresh acceptance only: a repeat click returns `already_accepted` and must not re-alert.
  if (payment_via === "jyt_link" && (result as any)?.cart_id && !(result as any)?.already_accepted) {
    await alertDeskPaymentLinkNeeded(req.scope, {
      enquiryId: req.params.id,
      enquiryTitle: (enquiry as any)?.title ?? null,
      producerName: (partner as any)?.name ?? null,
      quoteId: quote.id,
    })
  }

  res.status(201).json({ acceptance: result, checkout_url, payment_via })
}

/** Admin feed: "send this producer a payment link". Never fails the accept. */
async function alertDeskPaymentLinkNeeded(
  scope: any,
  input: { enquiryId: string; enquiryTitle: string | null; producerName: string | null; quoteId: string }
) {
  try {
    await scope.resolve(Modules.NOTIFICATION).createNotifications({
      to: "",
      channel: "feed",
      template: "admin-ui",
      data: {
        title: `${input.producerName || "A producer"} accepted a quote: send the payment link`,
        description: `"${input.enquiryTitle || "Buying request"}": the supplier has no shop of their own, so the producer is waiting for a JYT payment link. Open the buying request and click Send payment link.`,
        metadata: {
          kind: "enquiry_payment_link_needed",
          enquiry_id: input.enquiryId,
          quote_id: input.quoteId,
          severity: "warning",
          action_required: true,
        },
      },
    })
  } catch (e: any) {
    scope
      .resolve(ContainerRegistrationKeys.LOGGER)
      ?.warn?.(`[enquiry-accept] payment-link alert failed for ${input.enquiryId}: ${e?.message ?? e}`)
  }
}
