import { z } from "@medusajs/framework/zod"

import { PartnerInventoryShipmentBodySchema } from "../../../lib/inventory-order-partner-shipment"

export const PartnerOrderLinkCancelSchema = z.object({
  reason: z.string().trim().min(1).max(1000),
})
export type PartnerOrderLinkCancelReq = z.infer<typeof PartnerOrderLinkCancelSchema>

/**
 * Ship from the link: the portal's own Ship body, cut down to the fields its
 * form sends (each checked by the portal's rule), plus `confirmed`: the
 * partner has seen the summary. `.strict()` refuses any other field.
 */
export const PartnerOrderLinkShipSchema = PartnerInventoryShipmentBodySchema.pick({
  carrier: true,
  weight_grams: true,
  dimensions_cm: true,
  preferred_courier_id: true,
  pickup_date: true,
  pickup_time: true,
  declared_value: true,
  eway_bill: true,
  notes: true,
})
  .extend({ carrier: z.string().trim().min(1).max(40), confirmed: z.literal(true) })
  .strict()
export type PartnerOrderLinkShipReq = z.infer<typeof PartnerOrderLinkShipSchema>
