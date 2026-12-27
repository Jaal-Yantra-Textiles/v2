import { z } from "@medusajs/framework/zod"

/**
 * Bodies for /partners/inventory/* (#3062 slice 6). Shapes follow Medusa's
 * admin inventory API; only the fields a partner may set are accepted.
 */
const dims = {
  sku: z.string().trim().min(1).nullish(),
  title: z.string().trim().min(1).nullish(),
  description: z.string().nullish(),
  material: z.string().nullish(),
  origin_country: z.string().nullish(),
  hs_code: z.string().nullish(),
  mid_code: z.string().nullish(),
  weight: z.number().nonnegative().nullish(),
  length: z.number().nonnegative().nullish(),
  height: z.number().nonnegative().nullish(),
  width: z.number().nonnegative().nullish(),
  requires_shipping: z.boolean().optional(),
  thumbnail: z.string().nullish(),
}

const levelCreate = z
  .object({
    location_id: z.string().min(1),
    stocked_quantity: z.number().int().nonnegative().optional(),
    incoming_quantity: z.number().int().nonnegative().optional(),
  })
  .strict()

export const PartnerInventoryItemCreate = z
  .object({
    ...dims,
    /** At least one of YOUR locations: an item with no level here would be invisible to you. */
    location_levels: z.array(levelCreate).min(1),
  })
  .strict()

export const PartnerInventoryItemUpdate = z.object(dims).strict()

export const PartnerLocationLevelCreate = levelCreate

export const PartnerLocationLevelUpdate = z
  .object({
    stocked_quantity: z.number().int().nonnegative().optional(),
    incoming_quantity: z.number().int().nonnegative().optional(),
  })
  .strict()

export const PartnerLocationLevelsBatch = z
  .object({
    create: z.array(levelCreate).optional(),
    update: z
      .array(
        z
          .object({
            location_id: z.string().min(1),
            stocked_quantity: z.number().int().nonnegative().optional(),
            incoming_quantity: z.number().int().nonnegative().optional(),
          })
          .strict()
      )
      .optional(),
    /** Location ids whose level to remove. */
    delete: z.array(z.string().min(1)).optional(),
    force: z.boolean().optional(),
  })
  .strict()

export const ADJUSTMENT_REASONS = ["count", "damaged", "lost", "found", "returned", "received", "used", "other"] as const

export const PartnerLevelAdjust = z
  .object({
    /** Signed: +5 adds five, -3 takes three away. Not 0. */
    adjustment: z.number().int().refine((n) => n !== 0, "adjustment can't be 0"),
    reason: z.enum(ADJUSTMENT_REASONS),
    note: z.string().max(500).nullish(),
  })
  .strict()

export const PartnerReservationCreate = z
  .object({
    inventory_item_id: z.string().min(1),
    location_id: z.string().min(1),
    quantity: z.number().int().positive(),
    description: z.string().nullish(),
    line_item_id: z.string().nullish(),
    allow_backorder: z.boolean().optional(),
    metadata: z.record(z.string(), z.unknown()).nullish(),
  })
  .strict()

export const PartnerReservationUpdate = z
  .object({
    quantity: z.number().int().positive().optional(),
    location_id: z.string().min(1).optional(),
    description: z.string().nullish(),
    metadata: z.record(z.string(), z.unknown()).nullish(),
  })
  .strict()

const address = z
  .object({
    address_1: z.string().min(1).optional(),
    address_2: z.string().nullish(),
    company: z.string().nullish(),
    city: z.string().nullish(),
    country_code: z.string().length(2).optional(),
    phone: z.string().nullish(),
    province: z.string().nullish(),
    postal_code: z.string().nullish(),
  })
  .strict()

export const PartnerStockLocationUpdate = z
  .object({
    name: z.string().trim().min(1).optional(),
    address: address.optional(),
  })
  .strict()

export type PartnerInventoryItemCreateT = z.infer<typeof PartnerInventoryItemCreate>
export type PartnerLocationLevelsBatchT = z.infer<typeof PartnerLocationLevelsBatch>
