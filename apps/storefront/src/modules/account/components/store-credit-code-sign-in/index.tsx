"use client"

import { usePathname } from "next/navigation"
import React from "react"

import { CODE_SIGN_IN_PROMPT } from "@lib/util/store-credit"
import EmailCodeLogin from "@modules/account/components/email-code-login"

/**
 * For a customer signed in by PASSWORD, at checkout and on the account page.
 *
 * Store credit is given to an email address, and the backend shows it only to
 * a sign-in that proved that address: a code sent to it. A password proves
 * nothing about who owns the address, so such a session is shown no credit at
 * all. This says so in one line and starts the code sign-in for the address
 * they are already signed in with, then comes back to this same page.
 */
const StoreCreditCodeSignIn = ({ email }: { email?: string | null }) => {
  const pathname = usePathname()
  const [returnTo, setReturnTo] = React.useState<string | null>(null)

  return (
    <div className="flex flex-col gap-y-3" data-testid="store-credit-verify">
      <p className="txt-medium text-ui-fg-subtle">
        {CODE_SIGN_IN_PROMPT}.{" "}
        {!returnTo && (
          <button
            type="button"
            // Read when pressed, so the page's query string comes back too.
            onClick={() => setReturnTo(`${pathname}${window.location.search}`)}
            className="text-ui-fg-interactive hover:text-ui-fg-interactive-hover underline"
            data-testid="store-credit-verify-start"
          >
            Email me a code
          </button>
        )}
      </p>
      {returnTo && (
        <div className="w-full max-w-sm">
          <EmailCodeLogin
            redirectTo={returnTo}
            initialEmail={email ?? null}
            autoSend={!!email}
          />
        </div>
      )}
    </div>
  )
}

export default StoreCreditCodeSignIn
