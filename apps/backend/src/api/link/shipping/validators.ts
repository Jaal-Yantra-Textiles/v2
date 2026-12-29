import { z } from "@medusajs/framework/zod"

import { COD_CARRIER } from "../../../modules/shipping-providers/cod-carrier"

/**
 * #343 — what an instance may send. Note what is NOT here: no partner id and
 * no ship-from. The partner comes from the link token, the ship-from from the
 * partner's own location on JYT.
 */
const pincode = z.string().trim().min(3).max(12)

const dimensions = z.object({
  length: z.number().positive(),
  width: z.number().positive(),
  height: z.number().positive(),
})

const address = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(5).max(20),
  email: z.string().email().optional(),
  address_1: z.string().trim().min(1).max(255),
  address_2: z.string().trim().max(255).optional(),
  city: z.string().trim().min(1).max(100),
  state: z.string().trim().min(1).max(100),
  pincode,
  country: z.string().trim().max(60).optional(),
})

const item = z.object({
  name: z.string().trim().min(1).max(255),
  sku: z.string().max(100).optional(),
  quantity: z.number().int().positive(),
  unit_price: z.number().nonnegative(),
  hsn: z.string().max(20).optional(),
})

export const LinkRatesSchema = z.object({
  destination_pincode: pincode,
  destination_country: z.string().max(60).optional(),
  weight_grams: z.number().int().positive().max(1_000_000),
  dimensions_cm: dimensions.optional(),
  cod: z.boolean().optional(),
  cod_amount: z.number().nonnegative().optional(),
  declared_value: z.number().nonnegative().optional(),
  carriers: z.array(z.string().max(30)).max(10).optional(),
}).strict()

export const LinkBookSchema = z.object({
  carrier: z.string().min(1).max(30),
  reference_id: z.string().trim().min(1).max(64),
  to: address,
  items: z.array(item).min(1).max(100),
  weight_grams: z.number().int().positive().max(1_000_000),
  dimensions_cm: dimensions.optional(),
  payment_mode: z.enum(["prepaid", "cod"]),
  cod_amount: z.number().positive().optional(),
  sub_total: z.number().nonnegative().optional(),
  preferred_courier_id: z.union([z.number(), z.string().max(40)]).optional(),
  product_description: z.string().max(255).optional(),
}).strict().refine((b) => b.payment_mode !== "cod" || b.carrier === COD_CARRIER, {
  path: ["carrier"],
  message: "A cash on delivery parcel goes by Delhivery only.",
})

/** The PIN is optional: without one the question is only "can this seller take cash at all?". */
export const LinkCodSchema = z.object({ pincode: z.string().regex(/^[1-9][0-9]{5}$/).optional() })

export const LinkPickupSchema = z.object({
  awb: z.string().trim().min(1).max(64),
  pickup_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  pickup_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
  expected_package_count: z.number().int().positive().max(1000).optional(),
}).strict()

export const LinkCancelSchema = z.object({ awb: z.string().trim().min(1).max(64) }).strict()

export type LinkRatesBody = z.infer<typeof LinkRatesSchema>
export type LinkBookBody = z.infer<typeof LinkBookSchema>
export type LinkPickupBody = z.infer<typeof LinkPickupSchema>
export type LinkCancelBody = z.infer<typeof LinkCancelSchema>
