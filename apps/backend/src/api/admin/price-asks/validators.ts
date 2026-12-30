import { z } from "@medusajs/framework/zod"

const note = z.string().trim().max(1000).nullish().transform((s) => s || null)
const amount = z.number().positive().max(1_000_000_000)

export const AdminRevisePriceAskReq = z
  .object({
    /** The new price of a piece, in the quote's currency. Left out = unchanged. */
    lines: z.array(z.object({ variant_id: z.string().min(1), unit_amount: amount }).strict()).min(1).max(100),
    ttl_days: z.number().int().min(1).max(365).nullish(),
    note,
    preview: z.boolean().optional(),
  })
  .strict()
export type AdminRevisePriceAskReqType = z.infer<typeof AdminRevisePriceAskReq>

export const AdminAskShopReq = z
  .object({
    /** JYT's own figure. Never the buyer's. */
    amount: amount.nullish(),
    basis: z.enum(["piece", "total"]).optional(),
    same_as_buyer_ok: z.boolean().optional(),
    preview: z.boolean().optional(),
  })
  .strict()
export type AdminAskShopReqType = z.infer<typeof AdminAskShopReq>

export const AdminAnswerPriceAskReq = z.object({ outcome: z.enum(["revised", "declined"]), note }).strict()
export type AdminAnswerPriceAskReqType = z.infer<typeof AdminAnswerPriceAskReq>
