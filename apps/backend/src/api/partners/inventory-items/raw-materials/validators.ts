import { z } from "@medusajs/framework/zod"

/**
 * A material a partner or maker has on their own shelf — the "local
 * inventory" case: thread bought in the market, a lining they already hold.
 *
 * 🔑 `price_per_unit` is the PARTNER'S price and is recorded as PENDING. It is
 * never written to `unit_cost` here: the design cost engine reads
 * `raw_materials.unit_cost`, so writing it there would move design cost (and
 * what we may owe the partner) on the partner's word alone. An admin approves
 * it into `unit_cost` (founder 2026-12-05).
 */
export const PartnerLocalMaterialSchema = z.object({
  name: z.string().trim().min(1, "name is required"),
  description: z.string().trim().optional(),
  composition: z.string().trim().optional(),
  material_type: z.string().trim().optional(),
  color: z.string().trim().optional(),
  unit_of_measure: z
    .enum(["Meter", "Yard", "Kilogram", "Gram", "Piece", "Roll", "Other"])
    .optional(),
  width: z.string().trim().optional(),
  weight: z.string().trim().optional(),
  grade: z.string().trim().optional(),
  /** Free-form specs, e.g. { weave: "plain", gsm: "120" }. */
  specifications: z.record(z.string(), z.any()).optional(),
  price_per_unit: z.number().nonnegative().optional(),
  currency: z
    .string()
    .trim()
    .toLowerCase()
    .length(3, "currency is a 3-letter code, e.g. inr")
    .optional(),
  /** How much they hold right now, in `unit_of_measure`. Stocked at their warehouse. */
  quantity_on_hand: z.number().nonnegative().optional(),
  /** Photo URLs (from the partner media upload). */
  photos: z.array(z.string().url()).optional(),
})

export type PartnerLocalMaterialInput = z.infer<typeof PartnerLocalMaterialSchema>

export const PartnerPostLocalMaterialReq = PartnerLocalMaterialSchema
export type PartnerPostLocalMaterialReq = PartnerLocalMaterialInput

/**
 * Add a material to a design or a run: EITHER an existing inventory item
 * (picked from the catalog) OR a new local material, never both.
 */
export const PartnerAttachMaterialReq = z
  .object({
    inventory_item_id: z.string().min(1).optional(),
    material: PartnerLocalMaterialSchema.optional(),
    /** Metres of cloth are fractional — never `.int()` (#2315). */
    planned_quantity: z.number().positive().optional(),
    note: z.string().trim().max(500).optional(),
  })
  .refine((b) => Boolean(b.inventory_item_id) !== Boolean(b.material), {
    message: "Send either inventory_item_id or material, not both.",
  })

export type PartnerAttachMaterialReq = z.infer<typeof PartnerAttachMaterialReq>
