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
  /** Freight to the maker at actual cost, INR. No fee is added. 0 removes it. */
  amount: z.number().nonnegative(),
  notes: z.string().max(2000).optional(),
})

export const adminResolveShortfallSchema = z.object({
  notes: z.string().min(1).max(2000),
})
