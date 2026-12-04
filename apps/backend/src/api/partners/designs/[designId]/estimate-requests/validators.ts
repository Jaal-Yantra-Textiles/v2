import { z } from "zod"

import { MAX_MAKERS_PER_REQUEST } from "../../../../../modules/design_inquiry/lib/estimate"

/**
 * #2753 S2c — what a producer asks makers to price. Facets, not prose, so the
 * ask can be compared and remembered (S2e).
 */
export const EstimateFacetsSchema = z.object({
  /** A technique slug, as on rate cards (e.g. "hand_embroidery"). */
  technique: z.string().min(2).max(64),
  style_text: z.string().max(2000).optional().nullable(),
  material: z.string().max(200).optional().nullable(),
  size: z.string().max(200).optional().nullable(),
  quantity: z.number().int().positive().max(100000),
  complexity: z.enum(["simple", "moderate", "complex"]).optional().nullable(),
  finishes: z.array(z.string().min(1).max(100)).max(20).optional().nullable(),
})

export const PartnerCreateEstimateRequestReq = z.object({
  maker_ids: z.array(z.string().min(1)).min(1).max(MAX_MAKERS_PER_REQUEST),
  facets: EstimateFacetsSchema,
  note: z.string().max(2000).optional().nullable(),
  /** Photos of THIS design to show the makers (validated server-side). */
  reference_media_ids: z.array(z.string().min(1)).max(10).optional().nullable(),
})
export type PartnerCreateEstimateRequestReq = z.infer<typeof PartnerCreateEstimateRequestReq>

/** #2753 S2d — which maker's estimate the producer takes. */
export const PartnerAcceptEstimateReq = z.object({
  response_id: z.string().min(1),
})
export type PartnerAcceptEstimateReq = z.infer<typeof PartnerAcceptEstimateReq>
