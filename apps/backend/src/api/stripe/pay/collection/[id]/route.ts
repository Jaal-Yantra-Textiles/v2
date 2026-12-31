/**
 * GET /stripe/pay/collection/:id — the buyer's page for an OUTSTANDING payment
 * collection (#1985).
 *
 * `:id` is the PAYMENT COLLECTION id. This is the rail for money raised by an
 * order EDIT: adding or re-pointing items leaves the order owing a difference,
 * and core records that as a second, non-completed payment collection.
 *
 * ## Why this route exists
 *
 * The admin's "Copy payment link" button builds
 * `${storefrontUrl}/payment-collection/:id?order_id=:order` and hands it to the
 * operator. Two things were wrong with that: `storefrontUrl` was never
 * configured (so the copied string had no host at all), and no storefront
 * implements that page — in EITHER of our two storefront apps. Pointing the
 * button at the backend instead means ONE implementation rather than two, on
 * the same hosted-Stripe rail the deposit and the balance already use and that
 * is already proven in production.
 *
 * It also stays correct for every tenant. The storefront is multi-tenant — the
 * house shop and partner shops are different apps on different domains — but
 * `storefrontUrl` is a single value baked into the admin bundle at BUILD time,
 * so it could only ever have named one of them. The backend is single, and this
 * page resolves the partner's Stripe Connect routing per collection.
 *
 * ## Unlike `stripe/pay/balance/:id`
 *
 * The balance page's session is minted by `request-order-balance` before the
 * link is sent. Nothing mints one for an order edit, so this page creates it on
 * demand — see `openPaymentLink`, which also offers PayU: the shop's own
 * account when it has one, else JYT's.
 *
 * Public, like the deposit's page, the balance page and a PayU link: the buyer
 * opens it directly and the unguessable ULID is the credential.
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { sendPayHtml } from "../../../lib/collection-page"
import {
  buildStripePaymentPageHtml,
  clientSecretOf,
  formatAmount,
} from "../../../lib/payment-page"
import { depositReturnUrl } from "../../../../../lib/buying-requests/create"
import { depositForCollection } from "../../../../../lib/buying-requests/deposit-lookup"
import { openPaymentLink, payuStartPath } from "../../../../../lib/payments/order-link-payu"
import { backendOrigin } from "../../../../../lib/payments/payment-link-origin"
import { stripePublishableKeyFor } from "../../../../../lib/payments/stripe-accounts"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const logger: any = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const collectionId = req.params.id

  const { collection, session, payu_url, settled } = await openPaymentLink(
    req.scope,
    collectionId
  )

  if (!collection) {
    return sendPayHtml(
      res,
      404,
      buildStripePaymentPageHtml({
        state: "unavailable",
        title: "Payment link",
        message: "This payment link is not valid.",
      })
    )
  }

  // The deposit on a buying request (#2984): its own words, and a way back to the shop.
  const deposit = await depositForCollection(req.scope, collectionId)
  const shopUrl = deposit ? await depositReturnUrl(req.scope, deposit).catch(() => null) : null
  if (deposit && settled && shopUrl) return res.redirect(303, shopUrl)

  if (collection.status === "canceled" && !settled) {
    return sendPayHtml(
      res,
      410,
      buildStripePaymentPageHtml({
        state: "unavailable",
        title: "Payment link",
        message: deposit
          ? "You sent a newer request, so this deposit is no longer needed."
          : "This order has changed, so this link no longer works. Please use the newest payment link we emailed you.",
        backUrl: shopUrl,
      })
    )
  }

  /**
   * Paid is a first-class page, not a 404 — the same rule the balance page
   * follows. A buyer who pays and then reopens the link must be told the money
   * arrived, not shown an error that makes them wonder whether it did.
   */
  if (settled) {
    return sendPayHtml(
      res,
      200,
      buildStripePaymentPageHtml({
        state: "paid",
        title: "Payment received",
        message: deposit
          ? "Your deposit arrived and your request is with the shop. You can close this window."
          : "This payment has already been made. You can close this window.",
      })
    )
  }

  const clientSecret = clientSecretOf(session)
  // The key must belong to the account the session's intent lives on.
  const publishableKey = stripePublishableKeyFor(session?.provider_id)

  const stripeReady = Boolean(clientSecret && publishableKey)

  if (!stripeReady && !payu_url) {
    // Deliberately specific in the log and vague on the page: the buyer cannot
    // act on "no client secret", and the operator cannot act on "unavailable".
    logger?.error?.(
      `[pay-collection] cannot render collection=${collectionId} ` +
        `client_secret=${clientSecret ? "yes" : "no"} ` +
        `pk=${publishableKey ? "yes" : "no"}`
    )
    return sendPayHtml(
      res,
      200,
      buildStripePaymentPageHtml({
        state: "unavailable",
        title: "Payment link",
        message:
          "This payment link cannot be opened just now. Please contact us and we will send a new one.",
        backUrl: shopUrl,
      })
    )
  }

  return sendPayHtml(
    res,
    200,
    buildStripePaymentPageHtml({
      state: "pay",
      publishableKey: stripeReady ? publishableKey : null,
      // Same address, so a buyer on this page never leaves it to start PayU.
      payuAction: payu_url ? payuStartPath(collectionId) : null,
      message:
        req.query.from === "payu"
          ? "PayU has not confirmed a payment yet. If you paid, this page will show it within a few minutes; please do not pay twice."
          : undefined,
      // A Connect direct charge lives on the partner's account.
      stripeAccount: (session?.data as any)?.connect_account_id ?? null,
      clientSecret,
      amountLabel: formatAmount(collection.amount, collection.currency_code),
      title: deposit ? "Refundable deposit" : "Complete your payment",
      backUrl: shopUrl,
      ...(deposit ? { paidMessage: "Payment received. Your request is on its way to the shop." } : {}),
      afterPaidUrl: shopUrl,
      // Back to this same page: on return it re-reads the collection and, if
      // the money landed, renders the paid state instead of the form.
      returnUrl: `${backendOrigin()}/stripe/pay/collection/${collectionId}`,
    })
  )
}
