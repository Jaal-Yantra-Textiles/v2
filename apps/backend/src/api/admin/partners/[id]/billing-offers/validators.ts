import { z } from "@medusajs/framework/zod"

export const GrantPartnerBillingOfferSchema = z.object({
  kind: z.enum(["free_plan_months", "fees_percent_off", "fixed_off"]),
  value: z.coerce.number().positive(),
  /** fees_percent_off only: how many bills it lasts */
  bills: z.coerce.number().int().positive().optional().nullable(),
  reason: z.string().trim().min(1, "reason is required"),
  expires_at: z.string().datetime({ offset: true }).optional().nullable(),
  once_key: z.string().trim().min(1).optional().nullable(),
})
