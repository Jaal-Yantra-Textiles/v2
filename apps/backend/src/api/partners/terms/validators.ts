import { z } from "@medusajs/framework/zod"

export const partnerTermsAcceptSchema = z
  .object({
    version: z.string().min(1).max(32),
    accepted: z.literal(true),
    /** Which document: the seller terms (default, what older apps send) or
     *  the supply terms for partners who make for JYT (#2732). */
    kind: z.enum(["seller", "supply"]).optional(),
  })
  .strict()

export type PartnerTermsAcceptReq = z.infer<typeof partnerTermsAcceptSchema>
