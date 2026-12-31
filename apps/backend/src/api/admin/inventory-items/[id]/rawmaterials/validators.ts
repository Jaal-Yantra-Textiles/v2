import { z } from "@medusajs/framework/zod";

import { MAX_PACK_DISCOUNT_PERCENT } from "../../../../../modules/inventory_orders/lib/jyt-material"

const materialTypeSchema = z.object({
  name: z.string().min(1, "Name is required"),
  description: z.string().optional(),
  category: z.enum([
    "Fiber",
    "Yarn",
    "Fabric",
    "Trim",
    "Dye",
    "Chemical",
    "Accessory",
    "Other"
  ]).optional().default("Other"),
  properties: z.record(z.string(), z.any()).optional(),
  metadata: z.record(z.string(), z.any()).optional()
});

// Enum value lists kept as shared consts so the create (default-bearing) and
// update (default-free) schemas stay in sync without duplicating the literals.
const unitOfMeasureValues = [
  "Meter",
  "Yard",
  "Kilogram",
  "Gram",
  "Piece",
  "Roll",
  "Other",
] as const;

const rawMaterialStatusValues = [
  "Active",
  "Discontinued",
  "Under_Review",
  "Development",
] as const;

const rawMaterialDataSchema = z.object({
  name: z.string().min(1, "Name is required"),
  description: z.string().min(1, "Description is required").optional(),
  composition: z.string().min(1, "Composition is required"),
  specifications: z.record(z.string(), z.any()).optional(),
  unit_of_measure: z.enum(unitOfMeasureValues).optional().default("Other"),
  unit_cost: z.number().positive().optional(),
  cost_currency: z.string().optional(),
  minimum_order_quantity: z.number().positive().optional(),
  lead_time_days: z.number().positive().optional(),
  color: z.string().optional(),
  width: z.string().optional(),
  weight: z.string().optional(),
  grade: z.string().optional(),
  certification: z.record(z.string(), z.any()).optional(),
  usage_guidelines: z.string().optional(),
  storage_requirements: z.string().optional(),
  status: z.enum(rawMaterialStatusValues).optional().default("Active"),
  metadata: z.record(z.string(), z.any()).optional(),
  material_type: z.string().optional(),
  material_type_id: z.string().optional(),
  // #817 — the raw_material_group this colour belongs to. The workflow has
  // taken it all along; without it here the parse stripped it in silence and
  // the material was created ungrouped.
  group_id: z.string().optional(),
  media: z.record(z.string(), z.any()).optional()
});

export const rawMaterialSchema = z.object({
  rawMaterialData: rawMaterialDataSchema
});

export type RawMaterial = z.infer<typeof rawMaterialSchema>;
export type UpdateRawMaterial = Partial<RawMaterial>;

// `unit_of_measure` and `status` carry `.optional().default(...)` on the base
// schema. A `.default()` survives `.partial()` in Zod v4, so omitting them on a
// partial update would silently inject "Other"/"Active" and clobber a material's
// real unit/status (the route persists `rawMaterialData` straight to the update
// workflow). Re-declare as plain optional (no default) so omission stays omitted.
export const UpdateRawMaterialSchema = z.object({
  rawMaterialData: rawMaterialDataSchema.partial().extend({
    unit_of_measure: z.enum(unitOfMeasureValues).optional(),
    status: z.enum(rawMaterialStatusValues).optional(),
  }),
});


/** Decide on a partner LOCAL material's price (…/:rawMaterialId/partner-price). */
export const AdminDecidePartnerPriceReq = z.object({
  decision: z.enum(["approve", "reject"]),
  /** Approve a corrected figure instead of the partner's own. */
  unit_cost: z.number().nonnegative().optional(),
  note: z.string().trim().max(500).optional(),
})
export type AdminDecidePartnerPriceReq = z.infer<typeof AdminDecidePartnerPriceReq>

/** Who makes a material and its price for whole packs (…/:rawMaterialId/supply). */
export const AdminSetMaterialSupplyReq = z
  .object({
    supplier_partner_id: z.string().trim().min(1).nullish(),
    pack: z
      .object({
        size: z.number().positive().max(10000),
        discount_percent: z.number().positive().max(MAX_PACK_DISCOUNT_PERCENT),
        /** Said on purpose every time: it decides what JYT owes the supplier. */
        from_supplier: z.boolean(),
      })
      .strict()
      .nullish(),
  })
  .strict()
  .refine((b) => b.supplier_partner_id !== undefined || b.pack !== undefined, { message: "Send supplier_partner_id, pack, or both." })
export type AdminSetMaterialSupplyReq = z.infer<typeof AdminSetMaterialSupplyReq>

/** Weaving days (a range) and what the fabric's maker has ready. null = not known. */
export const AdminSetMaterialWeavingReq = z.object({
  days: z
    .object({ min: z.number().int().min(1).max(730), max: z.number().int().min(1).max(730) })
    .refine((d) => d.max >= d.min, "The longest time cannot be shorter than the shortest")
    .nullable()
    .optional(),
  ready_quantity: z.number().nonnegative().max(1_000_000).nullable().optional(),
})
