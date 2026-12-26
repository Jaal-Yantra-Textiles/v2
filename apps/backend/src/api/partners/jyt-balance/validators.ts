import { z } from "@medusajs/framework/zod"

/** #3062 — the partner chooses only the amount. Who pays, into which account and where PayU returns to are JYT's to set. */
export const PartnerBalanceTopupSchema = z.object({
  amount: z.number().positive(),
}).strict()
export type PartnerBalanceTopupBody = z.infer<typeof PartnerBalanceTopupSchema>
