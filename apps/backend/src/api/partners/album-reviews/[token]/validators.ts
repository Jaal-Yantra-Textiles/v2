import { z } from "@medusajs/framework/zod"

const rupees = z.union([z.number(), z.string(), z.null()]).optional()
/** A figure as typed on a phone. The rules (above zero, maxima, empty = null) live in `normalizeFabric`. */
const typedNumber = z.union([z.number().finite(), z.string().max(20), z.null()]).optional()

export const PartnerSaveAlbumReviewCardSchema = z.object({
  media_file_ids: z.array(z.string().min(1)).min(1).max(50),
  spinning: z.enum(["mill_spun", "hand_spun", "not_sure"]).nullable().optional(),
  wholesale_min: rupees,
  wholesale_max: rupees,
  retail_min: rupees,
  retail_max: rupees,
  note: z.string().max(1000).nullable().optional(),
  // Fabric links (`review.kind = "fabric"`) only; refused on a piece link.
  fibre: z.string().max(80).nullable().optional(),
  width: typedNumber,
  width_unit: z.enum(["cm", "inch"]).nullable().optional(),
  metres_available: typedNumber,
  /** Rupees for one metre. */
  price_per_metre: typedNumber,
  /** Smallest length sold, in metres. */
  min_length_m: typedNumber,
})
export type PartnerSaveAlbumReviewCardReq = z.infer<typeof PartnerSaveAlbumReviewCardSchema>
