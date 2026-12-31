import { z } from "@medusajs/framework/zod"

/**
 * #2990 — attach JYT's own material to the producer's design.
 *
 * `quantity` is in the material's own unit (metres of cloth are decimal).
 * No price field: the price is JYT's unit cost plus the fee, worked out and
 * frozen server-side. `terms` omitted = the account's default.
 */
export const partnerAttachJytMaterialSchema = z.object({
  inventory_item_id: z.string().min(1),
  quantity: z.number().positive(),
  /** What one piece needs, same unit. Saved on the design; left out = the design's figure stays as it is. */
  per_piece_quantity: z.number().positive().max(100000).optional(),
  location_id: z.string().min(1).optional(),
  earmark_id: z.string().min(1).optional(),
  maker_partner_id: z.string().min(1).optional(),
  terms: z.enum(["prepaid", "on_account"]).optional(),
  /** The sample price this fabric is for: what is already at that maker then has no minimum. */
  sample_response_id: z.string().min(1).optional(),
  /** Send true once `freight.text` (GET on this route) was shown: the producer then pays the whole freight. */
  freight_terms_shown: z.boolean().optional(),
})

export type PartnerAttachJytMaterialReq = z.infer<typeof partnerAttachJytMaterialSchema>

export const partnerJytMaterialMakerSchema = z.object({
  maker_partner_id: z.string().min(1),
})

export type PartnerJytMaterialMakerReq = z.infer<typeof partnerJytMaterialMakerSchema>
