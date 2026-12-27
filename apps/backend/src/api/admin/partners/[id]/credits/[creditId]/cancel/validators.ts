import { z } from "@medusajs/framework/zod"

/**
 * #3095 — cancel an Open credit: for a credit that records what a maker OWES
 * (a quality failure beyond the held part), this is the write-off. A reason is
 * required so the decision can be audited later.
 */
export const adminCancelPartnerCreditSchema = z.object({
  reason: z.string().trim().min(3).max(500),
})
export type AdminCancelPartnerCreditReq = z.infer<typeof adminCancelPartnerCreditSchema>
