import { z } from "@medusajs/framework/zod"

export const AdminResetPartnerTwoStepSchema = z.object({
  /** The team member's sign-in email. Two-step sign-in belongs to a person, not to the partner. */
  email: z.string().email(),
})

export type AdminResetPartnerTwoStepReq = z.infer<typeof AdminResetPartnerTwoStepSchema>
