import { z } from "@medusajs/framework/zod"

const slab = z.object({ upto_kg: z.number().positive(), amount: z.number().min(0) })
const zoneRate = z.object({
  flat: z.array(slab).min(1),
  step: z.object({ kg: z.number().positive(), amount: z.number().min(0) }).optional(),
  per_kg: z
    .object({ above_kg: z.number().min(0), amount: z.number().min(0), mode: z.enum(["whole", "excess"]).optional() })
    .optional(),
})
const zone = z.enum(["within_city", "within_state", "within_zone", "metros", "rest_of_india", "special_destination"])

export const RateCardSchema = z.object({
  carrier: z.string().min(1),
  service: z.string().min(1),
  name: z.string().min(1),
  lane: z.enum(["b2c", "b2b"]),
  currency: z.string().length(3).default("inr"),
  volumetric_divisor: z.number().int().positive(),
  fuel_surcharge_percent: z.number().min(0).max(100),
  zones: z.record(zone, zoneRate),
  risk_surcharge: z.object({ percent: z.number().min(0), min_amount: z.number().min(0).optional() }).nullable().optional(),
  valid_from: z.string().min(1),
  source: z.string().optional(),
  notes: z.string().optional(),
})

/**
 * Either ready cards, or the DTDC contract file as extracted from the PDF.
 * `preview: true` shows what would be saved and writes nothing.
 */
export const AdminSaveCarrierRateCardsReq = z
  .object({
    cards: z.array(RateCardSchema).min(1).optional(),
    dtdc_contract: z.record(z.string(), z.any()).optional(),
    preview: z.boolean().optional(),
  })
  .refine((b) => !!b.cards !== !!b.dtdc_contract, { message: "Send either cards or dtdc_contract" })

const address = z.object({ city: z.string().optional(), province: z.string().optional() })

export const AdminCarrierQuoteReq = z.object({
  from: address,
  to: address,
  actual_kg: z.number().positive(),
  boxes: z
    .array(z.object({ length_cm: z.number().positive(), width_cm: z.number().positive(), height_cm: z.number().positive() }))
    .optional(),
  declared_value: z.number().min(0).optional(),
  lane: z.enum(["b2c", "b2b", "any"]).optional(),
  carrier: z.string().optional(),
})
