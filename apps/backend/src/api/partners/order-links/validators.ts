import { z } from "@medusajs/framework/zod"

import { PartnerInventoryShipmentBodySchema } from "../../../lib/inventory-order-partner-shipment"

/**
 * Text the database cannot hold (a NUL character) is refused here. Without
 * this it reached the database, which threw, and the page got a crash: on
 * Ship that would have used up the link's one booking on a failed save.
 */
const holdable = (s: string) => !s.includes("\u0000")
const NOT_HOLDABLE = "This text has a character that cannot be saved."

export const PartnerOrderLinkCancelSchema = z.object({
  reason: z.string().trim().min(1).max(1000).refine(holdable, NOT_HOLDABLE),
})
export type PartnerOrderLinkCancelReq = z.infer<typeof PartnerOrderLinkCancelSchema>

/** The most one parcel booked from a link can be: 1 tonne, 5 m a side, ₹1 crore declared. */
export const LINK_PARCEL_MAX = { weight_grams: 1_000_000, side_cm: 500, declared_value: 10_000_000 } as const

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
  .extend({
    carrier: z.string().trim().min(1).max(40).refine(holdable, NOT_HOLDABLE),
    eway_bill: z.string().trim().max(20).refine(holdable, NOT_HOLDABLE).optional(),
    notes: z.string().trim().max(500).refine(holdable, NOT_HOLDABLE).optional(),
    confirmed: z.literal(true),
    // The portal's form is used by someone signed in. This one is open to
    // whoever holds the link, so the numbers are held to what a parcel can be:
    // a made-up weight or size must not reach a courier, or our team as a
    // request to book by hand.
    weight_grams: z.number().positive().max(LINK_PARCEL_MAX.weight_grams).optional(),
    dimensions_cm: z
      .object({
        length: z.number().positive().max(LINK_PARCEL_MAX.side_cm),
        breadth: z.number().positive().max(LINK_PARCEL_MAX.side_cm),
        height: z.number().positive().max(LINK_PARCEL_MAX.side_cm),
      })
      .partial()
      .strict()
      .optional(),
    declared_value: z.number().positive().max(LINK_PARCEL_MAX.declared_value).optional(),
    preferred_courier_id: z.union([z.string().trim().min(1).max(40).refine(holdable, NOT_HOLDABLE), z.number().int().positive().max(1e9)]).optional(),
  })
  .strict()
export type PartnerOrderLinkShipReq = z.infer<typeof PartnerOrderLinkShipSchema>
