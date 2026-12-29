import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { startPayuPayment } from "../../../../../../lib/payments/order-link-payu"
import { isPayuUrl, payuRedirectHtml, sendPayHtml } from "../../../../lib/collection-page"
import { buildStripePaymentPageHtml } from "../../../../lib/payment-page"

/**
 * POST /stripe/pay/collection/:id/payu — the buyer chose PayU on a payment
 * link (here or on the storefront). Starts the payment and sends them on to
 * PayU. A POST, so no link preview starts one. Public: the id is the
 * credential, as for the page itself.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const { id } = req.params
  const started = await startPayuPayment(req.scope, id)
  if (started.kind === "form" && isPayuUrl(started.action)) {
    return sendPayHtml(res, 200, payuRedirectHtml(started.action, started.fields))
  }
  if (started.kind === "page") return res.redirect(303, `/stripe/pay/collection/${encodeURIComponent(id)}`)
  return sendPayHtml(
    res,
    200,
    buildStripePaymentPageHtml({
      state: "unavailable",
      title: "Payment link",
      message: "PayU cannot be opened just now. Nothing was charged. Please try again in a few minutes.",
    })
  )
}
