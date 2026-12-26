import { z } from "@medusajs/framework/zod"

/** #3062 — staff record that a seller was sent the rest of buyer payments JYT collected. */
export const AdminLinkSellerPayoutSchema = z.object({
  txnids: z.array(z.string().trim().min(1).max(100)).min(1).max(200),
  reference: z.string().trim().min(3).max(120),
  include_on_hold: z.boolean().optional(),
}).strict()
export type AdminLinkSellerPayoutBody = z.infer<typeof AdminLinkSellerPayoutSchema>
