"use client"

import { login } from "@lib/data/customer"
import { LOGIN_VIEW } from "@modules/account/templates/login-template"
import ErrorMessage from "@modules/checkout/components/error-message"
import { SubmitButton } from "@modules/checkout/components/submit-button"
import Input from "@modules/common/components/input"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import EmailCodeLogin from "@modules/account/components/email-code-login"
import { useActionState, useState } from "react"

type Props = {
  setCurrentView: (view: LOGIN_VIEW) => void
  redirectTo?: string | null
}

const Login = ({ setCurrentView, redirectTo }: Props) => {
  const [message, formAction] = useActionState(login, null)
  // A code by email is the default: nothing to remember, and it works for a
  // first visit too. The password form stays for those who set one.
  const [usePassword, setUsePassword] = useState(false)

  return (
    <div
      className="max-w-sm w-full flex flex-col items-center"
      data-testid="login-page"
    >
      <h1 className="text-large-semi uppercase mb-6">Welcome back</h1>
      <p className="text-center text-base-regular text-ui-fg-base mb-8">
        {usePassword
          ? "Sign in with your email and password."
          : "Enter your email and we will send you a code to sign in. No password needed. New here? This makes your account too."}
      </p>
      {!usePassword && <EmailCodeLogin redirectTo={redirectTo} />}
      <form className={usePassword ? "w-full" : "hidden"} action={formAction}>
        {/* Hidden input for redirect URL after login - always render to preserve across re-renders */}
        <input type="hidden" name="redirect_to" value={redirectTo || ""} />
        <div className="flex flex-col w-full gap-y-2">
          <Input
            label="Email"
            name="email"
            type="email"
            title="Enter a valid email address."
            autoComplete="email"
            required
            data-testid="email-input"
          />
          <Input
            label="Password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            data-testid="password-input"
          />
        </div>
        <ErrorMessage error={message} data-testid="login-error-message" />
        <SubmitButton data-testid="sign-in-button" className="w-full mt-6">
          Sign in
        </SubmitButton>
        <div className="mt-4 text-center">
          <LocalizedClientLink
            href="/forgot-password"
            className="underline text-ui-fg-base text-small-regular"
            data-testid="forgot-password-link"
          >
            Forgot password?
          </LocalizedClientLink>
        </div>
      </form>
      <button
        type="button"
        onClick={() => setUsePassword((v) => !v)}
        className="underline text-ui-fg-base text-small-regular mt-6"
        data-testid="toggle-password-login"
      >
        {usePassword ? "Email me a code instead" : "Use a password instead"}
      </button>
      <span className="text-center text-ui-fg-base text-small-regular mt-3">
        Want to set a password?{" "}
        <button
          onClick={() => setCurrentView(LOGIN_VIEW.REGISTER)}
          className="underline"
          data-testid="register-button"
        >
          Join us
        </button>
        .
      </span>
    </div>
  )
}

export default Login
