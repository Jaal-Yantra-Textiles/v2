"use client"

import { isBtcpay, isManual, isPayU, isStripeLike } from "@lib/constants"
import { placeOrderOrExplain } from "@lib/data/cart"
import { HttpTypes } from "@medusajs/types"
import { Button } from "@medusajs/ui"
import { useElements, useStripe } from "@stripe/react-stripe-js"
import { useRouter } from "next/navigation"
import React, { useContext, useState } from "react"
import {
  madeToOrderTermsAccepted,
  needsMadeToOrderTerms,
} from "@lib/util/made-to-order"
import ErrorMessage from "../error-message"
import MadeToOrderTerms from "../made-to-order-terms"
import { StripeContext } from "../payment-wrapper/stripe-wrapper"

/**
 * The Place Order button is the last thing the buyer does, and it was the
 * smallest control on the page — Medusa's `size="large"` is a 40px auto-width
 * button, so it sat left-aligned and content-width under a full-width form.
 *
 * Full width and 48px tall on every breakpoint: 48 clears the 44px touch
 * target a thumb needs, and full width is what makes it read as the end of the
 * flow rather than one more field.
 *
 * Applied to the DISABLED placeholders too. They occupy the same slot before a
 * method is chosen, and sizing only the live ones makes the page jump the
 * moment the buyer picks one.
 */
const CTA_CLASS = "w-full h-12 text-base"

type PaymentButtonProps = {
  cart: HttpTypes.StoreCart
  selectedPaymentMethod?: string
  /** Pickup carts are not held back for a billing address. */
  isPickup?: boolean
  /**
   * Store credit covers the whole order. Place Order then needs no payment
   * method: it completes the cart directly.
   */
  nothingToPay?: boolean
  "data-testid": string
}

/**
 * #2732 — a cart with something made for this buyer asks for the
 * "made to order, no change of mind" tick first; Place Order stays disabled
 * until it is ticked.
 */
const PaymentButton: React.FC<PaymentButtonProps> = (props) => {
  const { cart } = props
  const needsTerms = needsMadeToOrderTerms(cart?.items as any)
  const [termsAccepted, setTermsAccepted] = useState(() =>
    madeToOrderTermsAccepted((cart as any)?.metadata)
  )
  if (!needsTerms) return <PaymentButtonInner {...props} />
  return (
    <>
      <MadeToOrderTerms
        cartId={cart.id}
        accepted={termsAccepted}
        onChange={setTermsAccepted}
      />
      <PaymentButtonInner {...props} blocked={!termsAccepted} />
    </>
  )
}

const PaymentButtonInner: React.FC<PaymentButtonProps & { blocked?: boolean }> = ({
  cart,
  selectedPaymentMethod,
  isPickup = false,
  nothingToPay = false,
  blocked = false,
  "data-testid": dataTestId,
}) => {
  /**
   * A pickup still needs `shipping_address` — the buy link and the shipping
   * section give it the country alone, which tax and the order-confirmed
   * redirect read — but not a billing address: no provider on a pickup needs
   * one (see `CheckoutPaymentSection`'s `isPickup`). Courier carts unchanged.
   */
  const notReady =
    blocked ||
    !cart ||
    !cart.shipping_address ||
    (!isPickup && !cart.billing_address) ||
    !cart.email ||
    (cart.shipping_methods?.length ?? 0) < 1

  const paymentSession = cart.payment_collection?.payment_sessions?.[0]

  const activePaymentMethod =
    selectedPaymentMethod ?? paymentSession?.provider_id ?? ""

  const stripeReady = useContext(StripeContext)

  // Checked first: a method picked before the credit went on must not send a
  // buyer with nothing to pay to a card form or to PayU.
  if (nothingToPay) {
    return <ManualTestPaymentButton notReady={notReady} data-testid={dataTestId} />
  }

  switch (true) {
    case isStripeLike(activePaymentMethod):
      // `useStripe()`/`useElements()` throw outside an <Elements> provider, so
      // never mount the Stripe button until PaymentWrapper has actually wrapped
      // us (i.e. a Stripe session is pending and Stripe is loaded).
      return stripeReady ? (
        <StripePaymentButton
          notReady={notReady}
          cart={cart}
          data-testid={dataTestId}
        />
      ) : (
        <Button disabled size="large" className={CTA_CLASS}>
          Select a payment method
        </Button>
      )
    case isPayU(activePaymentMethod):
      return (
        <PayUPaymentButton
          notReady={notReady}
          cart={cart}
          data-testid={dataTestId}
        />
      )
    case isBtcpay(activePaymentMethod):
      return (
        <BtcpayPaymentButton
          cart={cart}
          notReady={notReady}
          data-testid={dataTestId}
        />
      )
    case isManual(activePaymentMethod):
      return (
        <ManualTestPaymentButton notReady={notReady} data-testid={dataTestId} />
      )
    default:
      return (
        <Button disabled size="large" className={CTA_CLASS}>
          Select a payment method
        </Button>
      )
  }
}

const PayUPaymentButton = ({
  cart,
  notReady,
  "data-testid": dataTestId,
}: {
  cart: HttpTypes.StoreCart
  notReady: boolean
  "data-testid"?: string
}) => {
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const session = cart.payment_collection?.payment_sessions?.find(
    (s) => s.status === "pending"
  )

  const handlePayment = async () => {
    setSubmitting(true)
    setErrorMessage(null)

    try {
      const payuData = session?.data as Record<string, any> | undefined

      if (!payuData?.payment_url || !payuData?.hash) {
        throw new Error("PayU payment session not initialized")
      }

      // Create a form and submit to PayU
      const form = document.createElement("form")
      form.method = "POST"
      form.action = payuData.payment_url

      // Use the exact same values that were used to generate the hash
      const fields: Record<string, string> = {
        key: payuData.key || "",
        txnid: payuData.txnid || "",
        amount: payuData.amount || "",
        productinfo: payuData.productinfo || "",
        firstname: payuData.firstname || "",
        email: payuData.email || "",
        phone: payuData.phone || cart.billing_address?.phone || "",
        hash: payuData.hash || "",
        surl: `${window.location.origin}/api/payu/success?cart_id=${cart.id}`,
        furl: `${window.location.origin}/api/payu/failure?cart_id=${cart.id}`,
        udf1: payuData.udf1 || "",
        udf2: "",
        udf3: "",
        udf4: "",
        udf5: "",
      }

      // Lastname is not part of the hash, safe to add from cart
      if (cart.billing_address?.last_name) {
        fields.lastname = cart.billing_address.last_name
      }

      Object.entries(fields).forEach(([name, value]) => {
        const input = document.createElement("input")
        input.type = "hidden"
        input.name = name
        input.value = value
        form.appendChild(input)
      })

      document.body.appendChild(form)
      form.submit()
    } catch (err: any) {
      setErrorMessage(err.message || "Payment failed")
      setSubmitting(false)
    }
  }

  return (
    <>
      <Button
        disabled={notReady || !session}
        onClick={handlePayment}
        size="large"
        className={CTA_CLASS}
        isLoading={submitting}
        data-testid={dataTestId}
      >
        Pay with PayU
      </Button>
      <ErrorMessage
        error={errorMessage}
        data-testid="payu-payment-error-message"
      />
    </>
  )
}

const StripePaymentButton = ({
  cart,
  notReady,
  "data-testid": dataTestId,
}: {
  cart: HttpTypes.StoreCart
  notReady: boolean
  "data-testid"?: string
}) => {
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const router = useRouter()
  const onPaymentCompleted = async () => {
    try {
      // Returns the backend's own reason on a refusal (see the action).
      const result = await placeOrderOrExplain()
      if (!result.ok) {
        setErrorMessage(result.error)
        // A refusal is often about store credit (expired, cancelled, above
        // what the store allows): re-read the cart so that block is current.
        router.refresh()
      }
    } catch (err: any) {
      setErrorMessage(
        err?.message || "We could not place your order. Please try again."
      )
    } finally {
      setSubmitting(false)
    }
  }

  const stripe = useStripe()
  const elements = useElements()

  const session = cart.payment_collection?.payment_sessions?.find(
    (s) => s.status === "pending"
  )

  const disabled = !stripe || !elements ? true : false

  const handlePayment = async () => {
    setSubmitting(true)

    if (!stripe || !elements || !cart) {
      setSubmitting(false)
      return
    }

    // PaymentElement flow (#985): confirmPayment drives whichever method the
    // shopper picked in the element (cards, SEPA, iDEAL, Bancontact, …).
    // `redirect: "if_required"` keeps cards/wallets in-page and returns the
    // PaymentIntent; redirect-based methods navigate to Stripe and back to
    // `return_url` (the checkout page), where the Payment step's redirect-return
    // effect finalises the order. The billing details Stripe needs are collected
    // by the PaymentElement itself, so we no longer hand-build a payment_method.
    const returnUrl = `${window.location.origin}${window.location.pathname}`

    const { error, paymentIntent } = await stripe.confirmPayment({
      elements,
      confirmParams: { return_url: returnUrl },
      redirect: "if_required",
    })

    if (error) {
      const pi = error.payment_intent
      if (pi && (pi.status === "requires_capture" || pi.status === "succeeded")) {
        onPaymentCompleted()
        return
      }
      setErrorMessage(error.message || null)
      setSubmitting(false)
      return
    }

    if (
      paymentIntent &&
      (paymentIntent.status === "requires_capture" ||
        paymentIntent.status === "succeeded")
    ) {
      onPaymentCompleted()
      return
    }

    setSubmitting(false)
  }

  return (
    <>
      <Button
        disabled={disabled || notReady}
        onClick={handlePayment}
        size="large"
        className={CTA_CLASS}
        isLoading={submitting}
        data-testid={dataTestId}
      >
        Place order
      </Button>
      <ErrorMessage
        error={errorMessage}
        data-testid="stripe-payment-error-message"
      />
    </>
  )
}

const ManualTestPaymentButton = ({
  notReady,
}: {
  notReady: boolean
  "data-testid"?: string
}) => {
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const router = useRouter()
  const onPaymentCompleted = async () => {
    try {
      // Returns the backend's own reason on a refusal (see the action).
      const result = await placeOrderOrExplain()
      if (!result.ok) {
        setErrorMessage(result.error)
        // A refusal is often about store credit (expired, cancelled, above
        // what the store allows): re-read the cart so that block is current.
        router.refresh()
      }
    } catch (err: any) {
      setErrorMessage(
        err?.message || "We could not place your order. Please try again."
      )
    } finally {
      setSubmitting(false)
    }
  }

  const handlePayment = () => {
    setSubmitting(true)
    onPaymentCompleted()
  }

  return (
    <>
      <Button
        disabled={notReady}
        isLoading={submitting}
        onClick={handlePayment}
        size="large"
        className={CTA_CLASS}
        data-testid="submit-order-button"
      >
        Place order
      </Button>
      <ErrorMessage
        error={errorMessage}
        data-testid="manual-payment-error-message"
      />
    </>
  )
}

export default PaymentButton

/**
 * Bitcoin: send the buyer to BTCPay's checkout page for this session's
 * invoice. Payment is NOT trusted from the return — the order is placed when
 * the server reads the invoice back as Settled (see /api/btcpay/return).
 */
const BtcpayPaymentButton = ({
  cart,
  notReady,
  "data-testid": dataTestId,
}: {
  cart: HttpTypes.StoreCart
  notReady: boolean
  "data-testid"?: string
}) => {
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const session = cart.payment_collection?.payment_sessions?.find(
    (s) => s.status === "pending" && s.provider_id?.startsWith("pp_bitcoin")
  )
  const checkoutLink = (session?.data as Record<string, any> | undefined)?.checkout_link as string | undefined

  const handlePayment = () => {
    setErrorMessage(null)
    if (!checkoutLink || !/^https:\/\//.test(checkoutLink)) {
      setErrorMessage("Bitcoin payment is not ready. Please choose Bitcoin again.")
      return
    }
    setSubmitting(true)
    window.location.href = checkoutLink
  }

  return (
    <>
      <Button
        disabled={notReady || !checkoutLink}
        onClick={handlePayment}
        size="large"
        className={CTA_CLASS}
        isLoading={submitting}
        data-testid={dataTestId}
      >
        Pay with Bitcoin
      </Button>
      <ErrorMessage
        error={errorMessage}
        data-testid="btcpay-payment-error-message"
      />
    </>
  )
}
