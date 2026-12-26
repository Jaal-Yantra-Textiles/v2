import { z } from "@medusajs/framework/zod"

export const PartnerCreateProductTagReq = z.object({
  value: z.string().trim().min(1),
})
