import { z } from "@medusajs/framework/zod"

export const PartnerSaysHandmadeReq = z.object({ handmade: z.boolean() }).strict()

export type PartnerSaysHandmadeReqType = z.infer<typeof PartnerSaysHandmadeReq>
