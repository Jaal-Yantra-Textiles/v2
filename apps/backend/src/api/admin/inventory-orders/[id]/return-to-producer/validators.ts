import { z } from "@medusajs/framework/zod"

/** #2732 S1c-b — stop replacing a failed purchase; its money comes off the bill. */
export const returnPurchaseMoneySchema = z.object({
  notes: z.string().min(1).max(2000),
})

export type ReturnPurchaseMoneyReq = z.infer<typeof returnPurchaseMoneySchema>
