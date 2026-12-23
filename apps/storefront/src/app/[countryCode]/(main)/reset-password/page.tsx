import { Metadata } from "next"

import { readResetLink } from "@lib/util/password-reset"
import ResetPassword from "@modules/account/components/reset-password"

/**
 * Where the emailed "reset your password" link lands:
 * `/reset-password?token=…&email=…`. The email carries no country, so the
 * middleware first redirects to `/<country>/reset-password` and keeps the
 * query string.
 */
export const metadata: Metadata = {
  title: "Set a new password",
  description: "Set a new password for your account.",
  robots: { index: false, follow: false },
  // The token is in the address: never send it on to another site.
  referrer: "no-referrer",
}

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[]; email?: string | string[] }>
}) {
  const link = readResetLink(await searchParams)

  return (
    <div className="flex-1 small:py-12" data-testid="reset-password-container">
      <div className="content-container flex justify-center py-12">
        <ResetPassword link={link} />
      </div>
    </div>
  )
}
