import { z } from "@medusajs/framework/zod"

export const AdminCreateAlbumReviewLinkSchema = z.object({
  partner_id: z.string().min(1),
  label: z.string().max(200).optional(),
  /** Default 30 days. */
  expires_in_days: z.number().int().min(1).max(365).optional(),
  /** WhatsApp the partner the link. A message cannot be recalled. */
  send_whatsapp: z.boolean().optional(),
})
export type AdminCreateAlbumReviewLinkReq = z.infer<typeof AdminCreateAlbumReviewLinkSchema>

/** #2909 — turn a link's answered pieces into draft products. */
export const AdminDraftAlbumProductsSchema = z.object({
  preview: z.boolean().optional().default(true),
  price_from: z.enum(["none", "retail_min", "retail_max", "wholesale_min", "wholesale_max"]).optional().default("none"),
  title_prefix: z.string().trim().max(120).optional(),
  card_keys: z.array(z.string().min(1)).max(500).optional(),
  /** Default true: a piece's textile photo analysis gives the title and opening description. */
  use_analysis: z.boolean().optional().default(true),
})
export type AdminDraftAlbumProductsReq = z.infer<typeof AdminDraftAlbumProductsSchema>
