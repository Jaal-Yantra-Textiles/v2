import { z } from "@medusajs/framework/zod"

/** #343 — PayU over the link. No partner id and no merchant choice: JYT decides both. */
export const LinkPayuSessionSchema = z.object({
  amount: z.number().positive().max(10_000_000),
  currency_code: z.string().min(3).max(3),
  /** The instance's payment session id: returned on verify, so the instance can match it. */
  reference: z.string().trim().min(1).max(100),
  firstname: z.string().trim().min(1).max(60),
  email: z.string().email().max(254),
  phone: z.string().trim().max(20).optional(),
  productinfo: z.string().trim().max(100).optional(),
  surl: z.string().url().max(500),
  furl: z.string().url().max(500),
}).strict()

export const LinkPayuVerifySchema = z.object({ txnid: z.string().trim().min(1).max(40) }).strict()

export const LinkPayuRefundSchema = z.object({
  txnid: z.string().trim().min(1).max(40),
  amount: z.number().positive(),
}).strict()

export type LinkPayuSessionBody = z.infer<typeof LinkPayuSessionSchema>
export type LinkPayuVerifyBody = z.infer<typeof LinkPayuVerifySchema>
export type LinkPayuRefundBody = z.infer<typeof LinkPayuRefundSchema>
