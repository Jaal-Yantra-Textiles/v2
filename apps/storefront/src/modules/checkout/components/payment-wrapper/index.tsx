"use client"

import React from "react"
import StripeWrapper from "./stripe-wrapper"
import { HttpTypes } from "@medusajs/types"
import { isStripeLike } from "@lib/constants"
import { connectAccountOf, stripeKeyFor, stripePromiseFor } from "@lib/stripe-keys"

type PaymentWrapperProps = {
  cart: HttpTypes.StoreCart
  children: React.ReactNode
}

const PaymentWrapper: React.FC<PaymentWrapperProps> = ({ cart, children }) => {
  const paymentSession = cart.payment_collection?.payment_sessions?.find(
    (s) => s.status === "pending"
  )

  // The key follows the account the session was created on (AU vs main).
  const stripeKey = stripeKeyFor(paymentSession?.provider_id)
  // A Connect session lives on the partner's account: Stripe.js must know it.
  const connectAccountId = connectAccountOf(paymentSession?.data)
  const stripePromise = isStripeLike(paymentSession?.provider_id)
    ? stripePromiseFor(paymentSession?.provider_id, connectAccountId)
    : null

  if (
    isStripeLike(paymentSession?.provider_id) &&
    paymentSession &&
    stripePromise
  ) {
    return (
      <StripeWrapper
        key={`${stripeKey}|${connectAccountId ?? ""}`}
        paymentSession={paymentSession}
        stripeKey={stripeKey}
        stripePromise={stripePromise}
      >
        {children}
      </StripeWrapper>
    )
  }

  return <div>{children}</div>
}

export default PaymentWrapper
