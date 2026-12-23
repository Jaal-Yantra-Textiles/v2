import { Metadata } from "next"

import ForgotPassword from "@modules/account/components/forgot-password"

export const metadata: Metadata = {
  title: "Forgot your password?",
  description: "Get a link by email to set a new password.",
  robots: { index: false, follow: false },
}

export default function ForgotPasswordPage() {
  return (
    <div className="flex-1 small:py-12" data-testid="forgot-password-container">
      <div className="content-container flex justify-center py-12">
        <ForgotPassword />
      </div>
    </div>
  )
}
