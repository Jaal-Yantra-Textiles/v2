import { z } from "@medusajs/framework/zod"

/** #3062 — a partner adds to their deposit with JYT by PayU. No merchant choice: it is always JYT's account. */
export const LinkDepositTopupSchema = z.object({
  amount: z.number().positive().max(1_000_000),
  firstname: z.string().trim().min(1).max(60),
  email: z.string().email().max(254),
  phone: z.string().trim().max(20).optional(),
  surl: z.string().url().max(500),
  furl: z.string().url().max(500),
}).strict()
export type LinkDepositTopupBody = z.infer<typeof LinkDepositTopupSchema>
