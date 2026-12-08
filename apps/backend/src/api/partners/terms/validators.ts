import { z } from "@medusajs/framework/zod"

export const partnerTermsAcceptSchema = z
  .object({
    version: z.string().min(1).max(32),
    accepted: z.literal(true),
  })
  .strict()

export type PartnerTermsAcceptReq = z.infer<typeof partnerTermsAcceptSchema>
