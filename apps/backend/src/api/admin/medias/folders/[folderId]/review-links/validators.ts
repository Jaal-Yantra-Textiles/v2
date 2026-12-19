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
