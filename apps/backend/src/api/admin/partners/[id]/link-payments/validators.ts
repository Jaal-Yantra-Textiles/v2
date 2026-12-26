import { z } from "@medusajs/framework/zod"

/** #3062 — staff record that a seller was sent the rest of buyer payments JYT collected. */
export const AdminLinkSellerPayoutSchema = z.object({
  txnids: z.array(z.string().trim().min(1).max(100)).min(1).max(200),
  reference: z.string().trim().min(3).max(120),
  include_on_hold: z.boolean().optional(),
}).strict()

/** #3062 — staff say which sales JYT brought to the store: those pay commission. */
export const AdminLinkJytBroughtSchema = z.object({
  txnids: z.array(z.string().trim().min(1).max(100)).min(1).max(200),
  jyt_brought: z.boolean(),
}).strict()
export type AdminLinkJytBroughtBody = z.infer<typeof AdminLinkJytBroughtSchema>
export type AdminLinkSellerPayoutBody = z.infer<typeof AdminLinkSellerPayoutSchema>
