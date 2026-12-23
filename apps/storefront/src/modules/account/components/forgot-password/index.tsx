"use client"

import React from "react"

import { requestPasswordReset } from "@lib/data/password-reset"
import { isValidEmail, normalizeEmailInput } from "@modules/products/components/design-chat/lib/email-otp"
import {
  RESET_REQUEST_SENT_MESSAGE,
  describeResetError,
} from "@lib/util/password-reset"
import ErrorMessage from "@modules/checkout/components/error-message"
import Input from "@modules/common/components/input"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { Button } from "@medusajs/ui"

/**
 * Ask for a link to set a new password. The answer is the same for every
 * email, so the form does not say who has an account. Signing in with an
 * emailed code (the account page's default) is offered as the other way in:
 * it needs no password at all.
 */

const ForgotPassword = () => {
  const [email, setEmail] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [sent, setSent] = React.useState(false)

  const send = async () => {
    const normalized = normalizeEmailInput(email)
    if (!isValidEmail(normalized)) {
      setError(describeResetError("invalid_email"))
      return
    }
    setBusy(true)
    setError(null)
    try {
      const res = await requestPasswordReset(normalized)
      if (!res.ok) {
        setError(describeResetError(res.code))
        return
      }
      setEmail(normalized)
      setSent(true)
    } catch {
      setError(describeResetError("send_failed"))
    } finally {
      setBusy(false)
    }
  }

  const codeHint = (
    <p className="text-center text-ui-fg-base text-small-regular mt-6">
      No need for a password:{" "}
      <LocalizedClientLink
        href="/account"
        className="underline"
        data-testid="forgot-password-code-link"
      >
        sign in with a code sent to your email
      </LocalizedClientLink>
      .
    </p>
  )

  return (
    <div
      className="max-w-sm w-full flex flex-col items-center"
      data-testid="forgot-password-page"
    >
      <h1 className="text-large-semi uppercase mb-6">Forgot your password?</h1>
      {sent ? (
        <>
          <p
            className="text-center text-base-regular text-ui-fg-base mb-6"
            data-testid="forgot-password-sent"
          >
            {RESET_REQUEST_SENT_MESSAGE}
          </p>
          <button
            type="button"
            className="underline text-ui-fg-base text-small-regular"
            onClick={() => {
              setSent(false)
              setError(null)
            }}
            data-testid="forgot-password-again"
          >
            Use a different email
          </button>
        </>
      ) : (
        <>
          <p className="text-center text-base-regular text-ui-fg-base mb-8">
            Enter your email and we will send you a link to set a new password.
          </p>
          <form
            className="w-full"
            onSubmit={(e) => {
              e.preventDefault()
              send()
            }}
            data-testid="forgot-password-form"
          >
            <Input
              label="Email"
              name="email"
              type="email"
              title="Enter a valid email address."
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              data-testid="forgot-password-email-input"
            />
            <ErrorMessage error={error} data-testid="forgot-password-error" />
            <Button
              type="submit"
              size="large"
              className="w-full mt-6"
              isLoading={busy}
              disabled={busy || !email.trim()}
              data-testid="forgot-password-send-button"
            >
              Email me a reset link
            </Button>
          </form>
        </>
      )}
      {codeHint}
      <LocalizedClientLink
        href="/account"
        className="underline text-ui-fg-base text-small-regular mt-3"
        data-testid="forgot-password-back"
      >
        Back to sign in
      </LocalizedClientLink>
    </div>
  )
}

export default ForgotPassword
