import { z } from "@medusajs/framework/zod"

/** #3062 — JYT staff record money on an instance partner's deposit. A positive amount adds. */
export const AdminLinkDepositEntrySchema = z.object({
  kind: z.enum(["deposit", "refund", "adjustment"]).default("deposit"),
  amount: z.number().refine((n) => n !== 0, "Enter an amount").refine((n) => Math.abs(n) <= 10_000_000, "Too large"),
  reason: z.string().trim().min(3).max(500),
}).strict()
export type AdminLinkDepositEntryBody = z.infer<typeof AdminLinkDepositEntrySchema>

export const AdminLinkCreditLimitSchema = z.object({
  credit_limit: z.number().nonnegative().max(10_000_000),
  note: z.string().trim().max(500).optional(),
  /** JYT's own store: no fees kept, never held back for a deposit. Leave out to keep it as it is. */
  house: z.boolean().optional(),
}).strict()
export type AdminLinkCreditLimitBody = z.infer<typeof AdminLinkCreditLimitSchema>
