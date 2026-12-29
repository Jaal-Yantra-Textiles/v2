import { createWorkflow, transform, WorkflowResponse } from "@medusajs/framework/workflows-sdk"

import { attachProvenEmail } from "../email-otp/complete-email-otp-sign-in"

export type CompleteSocialSignInInput = {
  /** The store identity just made for this person (lib/social-sign-in/identity.ts). */
  auth_identity_id: string
  /** PROVEN by the provider. An address it does not vouch for goes through an emailed code instead. */
  email: string
  first_name: string | null
  last_name: string | null
}

/** Put a proven Google sign-in on the account for its email, or make that account. */
export const completeSocialSignInWorkflow = createWorkflow(
  "complete-social-sign-in",
  (input: CompleteSocialSignInInput) =>
    new WorkflowResponse(
      attachProvenEmail(transform({ input }, ({ input }) => ({ ...input, customer_id: null })) as any)
    )
)
