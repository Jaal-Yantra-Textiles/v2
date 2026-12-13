import { z } from "@medusajs/framework/zod"

/** A number box left empty arrives as NaN (valueAsNumber): treat it as "not given". */
const optionalPositive = z.preprocess(
  (v) => (typeof v === "number" && Number.isNaN(v) ? undefined : v),
  z.number().positive().optional()
)

export const CreateFulfillmentSchema = z.object({
  quantity: z.record(z.string(), z.number()),
  location_id: z.string(),
  shipping_option_id: z.string().optional(),
  send_notification: z.boolean().optional(),
  /** Asked only when the shipping method books a courier. */
  parcel: z
    .object({
      weight_grams: optionalPositive,
      length_cm: optionalPositive,
      width_cm: optionalPositive,
      height_cm: optionalPositive,
    })
    .optional(),
})
