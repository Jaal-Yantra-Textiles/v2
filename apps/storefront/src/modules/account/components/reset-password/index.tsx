"use client"

import React from "react"
import { useParams, useRouter } from "next/navigation"

import { resetPassword } from "@lib/data/password-reset"
import {
  MIN_PASSWORD_LENGTH,
  checkNewPassword,
  describeResetError,
  needsNewLink,
} from "@lib/util/password-reset"
import ErrorMessage from "@modules/checkout/components/error-message"
import Input from "@modules/common/components/input"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { Button } from "@medusajs/ui"

/**
 * Set a new password from the emailed link (`?token=…&email=…`). On success
 * the buyer is signed in and taken to their account; if the sign-in does not
 * go through they are sent to the sign-in form with the new password set.
 *
 * A link works once and for 15 minutes. A dead or cut-short link gets a plain
 * message and a way to ask for a new one, plus the sign-in code as the other
 * way in.
 */

type Props = {
  /** Null when the link carried no token or no email. */
  link: { token: string; email: string } | null
}

type Done = "signed_in" | "sign_in_needed" | null

const ResetPassword = ({ link }: Props) => {
  const router = useRouter()
  const { countryCode } = useParams()
  const [password, setPassword] = React.useState("")
  const [confirm, setConfirm] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const [errorCode, setErrorCode] = React.useState<string | null>(
    link ? null : "link_missing"
  )
  const [done, setDone] = React.useState<Done>(null)

  const submit = async () => {
    if (!link || busy) return
    const bad = checkNewPassword(password, confirm)
    if (bad) {
      setErrorCode(bad)
      return
    }
    setBusy(true)
    setErrorCode(null)
    try {
      const res = await resetPassword(link.token, link.email, password, confirm)
      if (!res.ok) {
        setErrorCode(res.code)
        setBusy(false)
        return
      }
      if (res.signedIn) {
        // `busy` stays on until the account page shows.
        setDone("signed_in")
        router.replace(`/${countryCode}/account`)
        router.refresh()
        return
      }
      setDone("sign_in_needed")
      setBusy(false)
    } catch {
      setErrorCode("unknown")
      setBusy(false)
    }
  }

  const otherWays = (
    <p className="text-center text-ui-fg-base text-small-regular mt-6">
      Or{" "}
      <LocalizedClientLink
        href="/account"
        className="underline"
        data-testid="reset-password-code-link"
      >
        sign in with a code sent to your email
      </LocalizedClientLink>
      . No password needed.
    </p>
  )

  if (done) {
    return (
      <div
        className="max-w-sm w-full flex flex-col items-center"
        data-testid="reset-password-page"
      >
        <h1 className="text-large-semi uppercase mb-6">Password changed</h1>
        <p
          className="text-center text-base-regular text-ui-fg-base mb-6"
          data-testid="reset-password-done"
        >
          {done === "signed_in"
            ? "Your new password is set. Taking you to your account."
            : "Your new password is set. Sign in with it to go on."}
        </p>
        <LocalizedClientLink
          href="/account"
          className="underline text-ui-fg-base text-small-regular"
          data-testid="reset-password-sign-in-link"
        >
          {done === "signed_in" ? "Go to your account" : "Sign in"}
        </LocalizedClientLink>
      </div>
    )
  }

  // A dead link: no form, since nothing typed into it could work.
  if (!link || needsNewLink(errorCode)) {
    return (
      <div
        className="max-w-sm w-full flex flex-col items-center"
        data-testid="reset-password-page"
      >
        <h1 className="text-large-semi uppercase mb-6">This link won&apos;t work</h1>
        <p
          className="text-center text-base-regular text-ui-fg-base mb-6"
          data-testid="reset-password-dead-link"
        >
          {describeResetError(errorCode ?? "link_missing")}
        </p>
        <LocalizedClientLink
          href="/forgot-password"
          className="underline text-ui-fg-base text-base-regular"
          data-testid="reset-password-new-link"
        >
          Email me a new link
        </LocalizedClientLink>
        {otherWays}
      </div>
    )
  }

  return (
    <div
      className="max-w-sm w-full flex flex-col items-center"
      data-testid="reset-password-page"
    >
      <h1 className="text-large-semi uppercase mb-6">Set a new password</h1>
      <p className="text-center text-base-regular text-ui-fg-base mb-8">
        For <span className="font-semibold">{link.email}</span>. Use at least{" "}
        {MIN_PASSWORD_LENGTH} characters.
      </p>
      <form
        className="w-full"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
        data-testid="reset-password-form"
      >
        {/* Lets a password manager file the new password under the right account. */}
        <input
          type="email"
          name="email"
          autoComplete="username"
          value={link.email}
          readOnly
          hidden
        />
        <div className="flex flex-col w-full gap-y-2">
          <Input
            label="New password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            data-testid="reset-password-input"
          />
          <Input
            label="New password again"
            name="confirm_password"
            type="password"
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            data-testid="reset-password-confirm-input"
          />
        </div>
        <ErrorMessage
          error={errorCode ? describeResetError(errorCode) : null}
          data-testid="reset-password-error"
        />
        <Button
          type="submit"
          size="large"
          className="w-full mt-6"
          isLoading={busy}
          disabled={busy || !password || !confirm}
          data-testid="reset-password-submit-button"
        >
          Save password and sign in
        </Button>
      </form>
      {otherWays}
    </div>
  )
}

export default ResetPassword
