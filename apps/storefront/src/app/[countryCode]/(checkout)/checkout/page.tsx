import { retrieveCart, retrieveQuoteTerms } from "@lib/data/cart"
import { retrieveCustomer } from "@lib/data/customer"
import PaymentWrapper from "@modules/checkout/components/payment-wrapper"
import { CartUpdateProvider } from "@modules/checkout/context/cart-update-context"
import CheckoutForm from "@modules/checkout/templates/checkout-form"
import CheckoutMobileSummary from "@modules/checkout/components/checkout-mobile-summary"
import CheckoutSummary from "@modules/checkout/templates/checkout-summary"
import { BUY_NOTICE_MESSAGES, isBuyNotice } from "@lib/util/buy-link"
import { Metadata } from "next"

import { notFound } from "next/navigation"

export const metadata: Metadata = {
  title: "Checkout",
  robots: { index: false, follow: false },
}

export default async function Checkout(props: {
  params: Promise<{ countryCode: string }>
  searchParams: Promise<{ buy_notice?: string | string[] }>
}) {
  const { countryCode } = await props.params
  const { buy_notice } = await props.searchParams
  // Set by the in-shop buy link (`/buy`) when it could not do everything it
  // was asked. Codes only, mapped to fixed text, so nothing from the URL is
  // ever rendered.
  const buyNotices = Array.from(
    new Set([buy_notice ?? []].flat().filter(isBuyNotice))
  )
  const cart = await retrieveCart()

  if (!cart) {
    return notFound()
  }

  // #1787 — the deposit must be visible here, not first met at Review.
  const [customer, quoteTerms] = await Promise.all([
    retrieveCustomer(),
    retrieveQuoteTerms(cart.id),
  ])

  return (
    <PaymentWrapper cart={cart}>
      <CartUpdateProvider>
        <div className="overflow-x-hidden">
          {/*
            Phone only. On desktop this is the right-hand column; below `lg`
            that column stacks UNDERNEATH the whole form, so without this the
            buyer meets the address and card fields before the amount.
          */}
          <CheckoutMobileSummary cart={cart} quoteTerms={quoteTerms} />

          {buyNotices.length > 0 && (
            <div
              role="status"
              className="lg:content-container px-4 pt-6 lg:px-0"
              data-testid="buy-link-notice"
            >
              <div className="rounded-md border border-ui-border-base bg-ui-bg-subtle p-3 txt-compact-small text-ui-fg-base flex flex-col gap-y-1">
                {buyNotices.map((n) => (
                  <p key={n}>{BUY_NOTICE_MESSAGES[n]}</p>
                ))}
              </div>
            </div>
          )}

          <div className="lg:content-container flex flex-col lg:grid lg:grid-cols-[7fr_5fr] min-h-screen">
            <CheckoutForm
              cart={cart}
              customer={customer}
              countryCode={countryCode}
            />
            <CheckoutSummary cart={cart} quoteTerms={quoteTerms} />
          </div>
        </div>
      </CartUpdateProvider>
    </PaymentWrapper>
  )
}