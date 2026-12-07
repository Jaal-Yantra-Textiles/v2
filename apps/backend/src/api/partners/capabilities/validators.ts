import { z } from "@medusajs/framework/zod"

import { RATE_UNITS, TECHNIQUE_SLUGS } from "../../../modules/partner_capability/lib/techniques"

/**
 * #2753 S2a — a maker keeps their own rate card.
 *
 * 🔴 No `partner_id`, `source` or `status` here, on purpose. The partner is the
 * caller; a rate they write is `partner_quoted` and live (founder 2026-12-04:
 * "live, labelled"). Letting the body pick `source` would let a maker pass their
 * own number off as our estimate, and `status` is ours to confirm.
 */
const rateFields = {
  technique: z.enum(TECHNIQUE_SLUGS),
  sample_id: z.string().min(1).nullable().optional(),
  unit: z.enum(RATE_UNITS).optional(),
  min_qty: z.number().int().positive().nullable().optional(),
  max_qty: z.number().int().positive().nullable().optional(),
  currency_code: z.string().length(3).toLowerCase().optional(),
  price_low: z.number().nonnegative(),
  price_high: z.number().nonnegative().nullable().optional(),
  setup_fee: z.number().nonnegative().nullable().optional(),
  lead_days: z.number().int().nonnegative().nullable().optional(),
  tax_basis: z.enum(["gst_exclusive", "gst_inclusive", "unknown"]).optional(),
  notes: z.string().max(2000).nullable().optional(),
}

const bandIsOrdered = (b: { min_qty?: number | null; max_qty?: number | null }) =>
  b.min_qty == null || b.max_qty == null || b.min_qty <= b.max_qty
const rangeIsOrdered = (b: { price_low?: number; price_high?: number | null }) =>
  b.price_low == null || b.price_high == null || b.price_low <= b.price_high

export const PartnerCreateCapabilityRateReq = z
  .object(rateFields)
  .strict()
  .refine(bandIsOrdered, { message: "min_qty cannot be more than max_qty" })
  .refine(rangeIsOrdered, { message: "price_low cannot be more than price_high" })
export type PartnerCreateCapabilityRateReq = z.infer<typeof PartnerCreateCapabilityRateReq>

export const PartnerUpdateCapabilityRateReq = z
  .object(rateFields)
  .partial()
  .strict()
  .refine((b) => Object.keys(b).length > 0, { message: "Nothing to update" })
  .refine(bandIsOrdered, { message: "min_qty cannot be more than max_qty" })
  .refine(rangeIsOrdered, { message: "price_low cannot be more than price_high" })
export type PartnerUpdateCapabilityRateReq = z.infer<typeof PartnerUpdateCapabilityRateReq>

export const PartnerListCapabilityRatesQuery = z.object({
  technique: z.string().optional(),
})
export type PartnerListCapabilityRatesQuery = z.infer<typeof PartnerListCapabilityRatesQuery>

/** Correct one of your own samples in place (same fields admin can fix). */
export const PartnerUpdateCapabilitySampleReq = z
  .object({
    title: z.string().min(1).optional(),
    technique: z.string().optional().nullable(),
    material: z.string().optional().nullable(),
    product_type: z.string().optional().nullable(),
    actions: z.array(z.string()).optional().nullable(),
    media_file_ids: z.array(z.string().min(1)).max(10).optional().nullable(),
    notes: z.string().optional().nullable(),
    captured_at: z.coerce.date().optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, { message: "Nothing to update." })
export type PartnerUpdateCapabilitySampleReq = z.infer<typeof PartnerUpdateCapabilitySampleReq>

/** "Take work from other partners" — the opt-in that makes a maker findable. */
export const PartnerCapabilitySettingsReq = z
  .object({
    accepts_partner_work: z.boolean().nullable().optional(),
    // Drop-ship maker directory: false hides this partner from sellers.
    dropship_listed: z.boolean().optional(),
  })
  .strict()
  .refine((b) => b.accepts_partner_work !== undefined || b.dropship_listed !== undefined, {
    message: "Nothing to change",
  })
export type PartnerCapabilitySettingsReq = z.infer<typeof PartnerCapabilitySettingsReq>
