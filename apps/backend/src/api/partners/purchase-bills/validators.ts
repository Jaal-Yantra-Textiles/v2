import { z } from "@medusajs/framework/zod"

/**
 * #2732 S1b — put purchases on one bill and pay it through JYT.
 * `deposit` pays `deposit_pct` (default 50) now and the rest later.
 */
export const partnerCreatePurchaseBillSchema = z.object({
  purchase_ids: z.array(z.string().min(1)).min(1).max(50),
  payment_mode: z.enum(["full", "deposit"]),
  deposit_pct: z.number().int().min(1).max(99).optional(),
})

export type PartnerCreatePurchaseBillReq = z.infer<typeof partnerCreatePurchaseBillSchema>
