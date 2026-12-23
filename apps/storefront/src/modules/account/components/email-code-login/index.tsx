"use client"

import React from "react"

import { finishCodeSignIn } from "@lib/data/customer"
import ErrorMessage from "@modules/checkout/components/error-message"
import Input from "@modules/common/components/input"
import { Button } from "@medusajs/ui"
import {
  OTP_CODE_LENGTH,
  describeOtpError,
  isCompleteCode,
  isValidEmail,
  needsNewCode,
  normalizeCodeInput,
  normalizeEmailInput,
  resendSecondsLeft,
} from "@modules/products/components/design-chat/lib/email-otp"

/**
 * Sign in with a code sent to the buyer's email: no password to set or
 * forget. A new email gets an account on its first code, so this is also how
 * someone joins. Uses the same routes as the design studio
 * (app/api/design-auth/*), which set the account session cookie.
 */

type Props = {
  redirectTo?: string | null
  /**
   * Start with this address filled in (a customer already signed in by
   * password, asked to prove the address with a code).
   */
  initialEmail?: string | null
  /** Send the code to `initialEmail` at once and open on the code step. */
  autoSend?: boolean
}

type Step = "email" | "code"

const postJson = async (url: string, body: unknown) => {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  return { ok: res.ok, status: res.status, data }
}

const EmailCodeLogin = ({ redirectTo, initialEmail, autoSend }: Props) => {
  const [step, setStep] = React.useState<Step>("email")
  const [email, setEmail] = React.useState(initialEmail ?? "")
  const [code, setCode] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [sentAt, setSentAt] = React.useState<number | null>(null)
  const [now, setNow] = React.useState(() => Date.now())

  const left = resendSecondsLeft(sentAt, now)
  React.useEffect(() => {
    if (!sentAt || left <= 0) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [sentAt, left])

  const sendCode = async (raw: string = email) => {
    const normalized = normalizeEmailInput(raw)
    if (!isValidEmail(normalized)) {
      setError(describeOtpError("invalid_email"))
      return
    }
    setBusy(true)
    setError(null)
    try {
      const res = await postJson("/api/design-auth/code", { email: normalized })
      if (!res.ok) {
        setError(describeOtpError(res.data?.code, res.data?.retry_after_seconds))
        return
      }
      setEmail(normalized)
      setCode("")
      setStep("code")
      setSentAt(Date.now())
      setNow(Date.now())
    } catch {
      setError(describeOtpError("send_failed"))
    } finally {
      setBusy(false)
    }
  }

  const verify = async (value = code) => {
    if (!isCompleteCode(value) || busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await postJson("/api/design-auth/verify", { email, code: value })
      if (!res.ok) {
        setError(describeOtpError(res.data?.code, res.data?.retry_after_seconds))
        if (needsNewCode(res.data?.code)) setCode("")
        setBusy(false)
        return
      }
    } catch {
      setError(describeOtpError("unknown"))
      setBusy(false)
      return
    }
    // Signed in: move the guest cart over and go where the buyer was headed.
    // This redirects, so `busy` stays on until the page changes.
    await finishCodeSignIn(redirectTo ?? null)
  }

  // Once, and only when asked: the customer pressed "Email me a code" for the
  // address they are already signed in with, so the code goes out at once.
  const autoSent = React.useRef(false)
  React.useEffect(() => {
    if (!autoSend || autoSent.current || !initialEmail) return
    autoSent.current = true
    void sendCode(initialEmail)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (step === "email") {
    return (
      <form
        className="w-full"
        onSubmit={(e) => {
          e.preventDefault()
          void sendCode()
        }}
        data-testid="email-code-login"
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
          data-testid="email-code-email-input"
        />
        <ErrorMessage error={error} data-testid="email-code-error" />
        <Button
          type="submit"
          size="large"
          className="w-full mt-6"
          isLoading={busy}
          disabled={busy || !email.trim()}
          data-testid="email-code-send-button"
        >
          Email me a sign-in code
        </Button>
      </form>
    )
  }

  return (
    <form
      className="w-full"
      onSubmit={(e) => {
        e.preventDefault()
        verify()
      }}
      data-testid="email-code-login"
    >
      <p className="text-small-regular text-ui-fg-base mb-4">
        We sent a 6-digit code to <span className="font-semibold">{email}</span>.{" "}
        <button
          type="button"
          className="underline"
          onClick={() => {
            setStep("email")
            setError(null)
          }}
          data-testid="email-code-change-email"
        >
          Change
        </button>
      </p>
      <Input
        label="6-digit code"
        name="code"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        maxLength={OTP_CODE_LENGTH + 2}
        value={code}
        onChange={(e) => {
          const next = normalizeCodeInput(e.target.value)
          setCode(next)
          if (isCompleteCode(next)) verify(next)
        }}
        data-testid="email-code-code-input"
      />
      <ErrorMessage error={error} data-testid="email-code-error" />
      <Button
        type="submit"
        size="large"
        className="w-full mt-6"
        isLoading={busy}
        disabled={busy || !isCompleteCode(code)}
        data-testid="email-code-verify-button"
      >
        Sign in
      </Button>
      <button
        type="button"
        onClick={() => void sendCode()}
        disabled={busy || left > 0}
        className="mt-4 text-small-regular text-ui-fg-subtle underline disabled:no-underline"
        data-testid="email-code-resend"
      >
        {left > 0 ? `Send a new code in ${left}s` : "Send a new code"}
      </button>
    </form>
  )
}

export default EmailCodeLogin
