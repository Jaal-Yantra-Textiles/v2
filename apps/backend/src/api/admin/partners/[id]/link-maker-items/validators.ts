import { z } from "@medusajs/framework/zod"

/** #3062 — a maker agreement, as JYT staff write it. Rupees, not paise. */
const fields = {
  title: z.string().trim().min(1).max(200),
  unit_price: z.number().positive().max(10_000_000),
  paid_by: z.enum(["partner", "jyt"]),
  weight_grams: z.number().int().positive().max(100_000).nullable(),
  courier_estimate: z.number().nonnegative().max(100_000).nullable(),
  from_location_id: z.string().trim().min(1).max(64).nullable(),
}

export const AdminMakerAgreementCreateSchema = z.object({
  maker_partner_id: z.string().trim().min(1).max(64),
  title: fields.title,
  unit_price: fields.unit_price,
  paid_by: fields.paid_by.default("partner"),
  weight_grams: fields.weight_grams.optional(),
  courier_estimate: fields.courier_estimate.optional(),
  from_location_id: fields.from_location_id.optional(),
}).strict()
export type AdminMakerAgreementCreateBody = z.infer<typeof AdminMakerAgreementCreateSchema>

export const AdminMakerAgreementUpdateSchema = z.object({
  title: fields.title.optional(),
  unit_price: fields.unit_price.optional(),
  paid_by: fields.paid_by.optional(),
  weight_grams: fields.weight_grams.optional(),
  courier_estimate: fields.courier_estimate.optional(),
  from_location_id: fields.from_location_id.optional(),
  status: z.enum(["active", "paused"]).optional(),
}).strict().refine((b) => Object.keys(b).length > 0, "Send at least one field to change")
export type AdminMakerAgreementUpdateBody = z.infer<typeof AdminMakerAgreementUpdateSchema>
