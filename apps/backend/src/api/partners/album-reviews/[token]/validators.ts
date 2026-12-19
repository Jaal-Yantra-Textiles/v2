import { z } from "@medusajs/framework/zod"

const rupees = z.union([z.number(), z.string(), z.null()]).optional()

export const PartnerSaveAlbumReviewCardSchema = z.object({
  media_file_ids: z.array(z.string().min(1)).min(1).max(50),
  spinning: z.enum(["mill_spun", "hand_spun", "not_sure"]).nullable().optional(),
  wholesale_min: rupees,
  wholesale_max: rupees,
  retail_min: rupees,
  retail_max: rupees,
  note: z.string().max(1000).nullable().optional(),
})
export type PartnerSaveAlbumReviewCardReq = z.infer<typeof PartnerSaveAlbumReviewCardSchema>
