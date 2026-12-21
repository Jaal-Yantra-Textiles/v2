import { z } from "@medusajs/framework/zod"

/**
 * #2990 — mark stock at a partner's warehouse as JYT's, held for one producer.
 * The stock must already be counted in at that partner's single warehouse.
 */
export const adminCreateMaterialEarmarkSchema = z.object({
  inventory_item_id: z.string().min(1),
  /** The partner whose warehouse the stock stands in (the maker). */
  holder_partner_id: z.string().min(1),
  /** The producer it is held for. */
  held_for_partner_id: z.string().min(1),
  held_for_design_id: z.string().min(1).optional(),
  quantity: z.number().positive(),
  /** What JYT paid per unit, when it differs from the material's listed cost. */
  unit_cost: z.number().positive().optional(),
  source_inventory_order_id: z.string().min(1).optional(),
  note: z.string().max(2000).optional(),
})

export const adminMaterialReceiptSchema = z.object({
  /** What JYT accepts as the count, overriding the maker's. */
  counted: z.number().nonnegative(),
  damaged: z.number().nonnegative().optional(),
  photos: z.array(z.string().url()).max(10).optional(),
  notes: z.string().min(1).max(2000),
})

export const adminMaterialFreightSchema = z.object({
  /** The ACTUAL freight JYT paid to the maker, INR. The producer is billed half (no fee); JYT absorbs the rest. 0 removes it. */
  amount: z.number().nonnegative(),
  notes: z.string().max(2000).optional(),
})

export const adminResolveShortfallSchema = z.object({
  notes: z.string().min(1).max(2000),
})

/** #2990 — JYT's quality check failed fabric after the maker's count. Preview first. */
export const adminMaterialQualityFailureSchema = z.object({
  failed_quantity: z.number().positive(),
  /** `replace`: ONE free replacement of the failed metres. `credit`: the failed metres credited in full on the producer's bill. */
  remedy: z.enum(["replace", "credit"]),
  notes: z.string().min(1).max(2000),
  photos: z.array(z.string().url()).max(10).optional(),
  /** Replace only: the JYT shelf to take it from (default: the fullest that has enough). */
  location_id: z.string().min(1).optional(),
  /** true = say what would happen, write nothing. */
  preview: z.boolean().optional(),
})

/** #2990 — close a finished run's JYT fabric: the unused part goes back to JYT (no credit). */
export const adminMaterialLeftoverSchema = z.object({
  run_id: z.string().min(1),
  /** true = say what would happen, write nothing. */
  preview: z.boolean().optional(),
  /** The admin looked at a run with NO consumption logged and confirms what is left. */
  admin_confirmed: z.boolean().optional(),
})

/**
 * #2990 — work was cancelled after some JYT fabric was cut: the producer pays
 * for the cut metres only, the rest goes back to JYT. Preview first.
 */
export const adminMaterialSettleCutSchema = z.object({
  /** How much was cut, in the material's own unit. Omitted = what consumption took off the line. 0 = nothing was cut. */
  cut_quantity: z.number().nonnegative().optional(),
  notes: z.string().max(2000).optional(),
  /** true = say what would happen, write nothing. */
  preview: z.boolean().optional(),
})
