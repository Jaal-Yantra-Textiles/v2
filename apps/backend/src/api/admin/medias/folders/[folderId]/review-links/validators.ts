import { z } from "@medusajs/framework/zod"

import { PartnerSaveAlbumReviewCardSchema } from "../../../../../partners/album-reviews/[token]/validators"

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

/**
 * #2909 — staff club photos of the same fabric / piece BEFORE the partner
 * answers, and may prefill the answer for him to check. Strict at every
 * level: an unknown key is refused, not dropped.
 */
/** The partner card's own fields (minus the photo ids); the rules live in `normalizeCard`. */
const AdminAlbumPrefillAnswerSchema = PartnerSaveAlbumReviewCardSchema.omit({ media_file_ids: true }).strict()

const AdminAlbumGroupSchema = z.union([
  /** Plain ids: club only. */
  z.array(z.string().min(1)).min(2).max(50),
  /** Ids plus an optional answer to prefill. One photo is allowed when it carries an answer. */
  z
    .object({
      media_ids: z.array(z.string().min(1)).min(1).max(50),
      answer: AdminAlbumPrefillAnswerSchema.nullable().optional(),
    })
    .strict()
    .refine((g) => g.media_ids.length >= 2 || !!g.answer, {
      message: "A group needs 2 or more photos, or one photo with an answer to prefill",
      path: ["media_ids"],
    }),
])

export const AdminClubAlbumReviewPhotosSchema = z
  .object({
    /** Up to 200 groups of this album's photos. */
    groups: z.array(AdminAlbumGroupSchema).max(200).optional().default([]),
    /**
     * First undo every club and prefill the partner has not answered. With
     * `groups` this replaces them; alone it puts every such photo back as its
     * own empty card.
     */
    clear_unanswered: z.boolean().optional().default(false),
    /** True: write nothing, return the counts. */
    preview: z.boolean().optional().default(false),
  })
  .strict()
  .refine((b) => b.groups.length > 0 || b.clear_unanswered === true, {
    message: "Give at least one group, or clear_unanswered: true",
    path: ["groups"],
  })
export type AdminClubAlbumReviewPhotosReq = z.infer<typeof AdminClubAlbumReviewPhotosSchema>
