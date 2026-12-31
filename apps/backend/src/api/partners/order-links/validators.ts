import { z } from "@medusajs/framework/zod"

export const PartnerOrderLinkCancelSchema = z.object({
  reason: z.string().trim().min(1).max(1000),
})
export type PartnerOrderLinkCancelReq = z.infer<typeof PartnerOrderLinkCancelSchema>

export const PartnerOrderLinkShipSchema = z.object({
  carrier: z.string().trim().min(1).max(60),
  tracking_number: z.string().trim().min(1).max(60),
})
export type PartnerOrderLinkShipReq = z.infer<typeof PartnerOrderLinkShipSchema>
