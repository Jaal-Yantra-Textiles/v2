import { z } from "@medusajs/framework/zod"

/** #3062 — a store's server says which `ref` a sale arrived with. JYT decides whether it is one of its codes. */
export const LinkReferralClaimSchema = z.object({
  ref: z.string().trim().min(1).max(120),
  txnids: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
  reference_id: z.string().trim().min(1).max(64).optional(),
}).strict()
export type LinkReferralClaimBody = z.infer<typeof LinkReferralClaimSchema>
