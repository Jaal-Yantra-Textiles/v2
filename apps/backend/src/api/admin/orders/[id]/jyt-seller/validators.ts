import { z } from "@medusajs/framework/zod"

export const AdminMarkJytSellerReq = z
  .object({
    jyt_is_seller: z.boolean(),
    /** Why JYT, and not the partner, sold this order. Kept on record. */
    reason: z.string().trim().min(3).max(500).nullish(),
  })
  .strict()
  .refine((b) => !b.jyt_is_seller || Boolean(b.reason), {
    message: "Say why JYT is the seller of this order.",
    path: ["reason"],
  })

export type AdminMarkJytSellerReqType = z.infer<typeof AdminMarkJytSellerReq>
