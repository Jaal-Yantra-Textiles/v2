import { z } from "@medusajs/framework/zod"

/** #3062 — staff make a JYT referral code for a dedicated store. */
export const AdminLinkReferralCreateSchema = z.object({
  label: z.string().trim().min(2).max(120),
}).strict()
export type AdminLinkReferralCreateBody = z.infer<typeof AdminLinkReferralCreateSchema>
