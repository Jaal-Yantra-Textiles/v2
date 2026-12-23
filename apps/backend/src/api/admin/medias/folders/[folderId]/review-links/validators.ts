import { z } from "@medusajs/framework/zod"

export const AdminCreateAlbumReviewLinkSchema = z.object({
  partner_id: z.string().min(1),
  /**
   * What the photos show, which decides the questions the partner is asked.
   * `piece` (default): spinning + wholesale/retail ₹ per piece. `fabric`:
   * fibre, width, metres available and the ₹ price for one metre.
   */
  kind: z.enum(["piece", "fabric"]).optional().default("piece"),
  label: z.string().max(200).optional(),
  /** Default 30 days. */
  expires_in_days: z.number().int().min(1).max(365).optional(),
  /** WhatsApp the partner the link. A message cannot be recalled. */
  send_whatsapp: z.boolean().optional(),
  /**
   * Tell the partner in their app: one bell entry plus a phone push to their
   * registered devices. Default false. A notification cannot be recalled.
   */
  notify_app: z.boolean().optional(),
})
export type AdminCreateAlbumReviewLinkReq = z.infer<typeof AdminCreateAlbumReviewLinkSchema>

/** #2909 — turn a link's answered pieces into draft products. */
export const AdminDraftAlbumProductsSchema = z.object({
  preview: z.boolean().optional().default(true),
  /** `price_per_metre` is for fabric links; the other four are for piece links. A mismatch is refused. */
  price_from: z
    .enum(["none", "retail_min", "retail_max", "wholesale_min", "wholesale_max", "price_per_metre"])
    .optional()
    .default("none"),
  /**
   * Default false (no sales channel, as before). True: the drafts go into the
   * link partner's OWN store sales channel and are recorded as theirs. Still
   * drafts; nothing is sent to the partner.
   */
  to_partner_store: z.boolean().optional().default(false),
  title_prefix: z.string().trim().max(120).optional(),
  card_keys: z.array(z.string().min(1)).max(500).optional(),
  /** Default true: a piece's textile photo analysis gives the title and opening description. */
  use_analysis: z.boolean().optional().default(true),
})
export type AdminDraftAlbumProductsReq = z.infer<typeof AdminDraftAlbumProductsSchema>
