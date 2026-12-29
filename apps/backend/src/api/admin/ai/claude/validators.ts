import { z } from "@medusajs/framework/zod"

const usd = z.number().min(0).max(2000)

/** The monthly limits for JYT's Claude credit. */
export const AdminClaudeBudgetSchema = z
  .object({
    total_usd: usd.optional(),
    partner_usd: usd.optional(),
    /** Billing day of the subscription. 29 to 31 fall on a short month's last day. */
    reset_day: z.number().int().min(1).max(31).optional(),
  })
  .strict()
export type AdminClaudeBudget = z.infer<typeof AdminClaudeBudgetSchema>
