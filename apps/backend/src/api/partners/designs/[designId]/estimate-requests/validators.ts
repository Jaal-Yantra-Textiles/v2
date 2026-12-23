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
  /** #2935 — an earlier estimate request on this design this stage comes after. */
  after_request_id: z.string().min(1).optional().nullable(),
})
export type PartnerCreateEstimateRequestReq = z.infer<typeof PartnerCreateEstimateRequestReq>

/**
 * #2947 — fill in what a sent request left out. Only the description of the
 * ask: the technique and the number of pieces are not here on purpose (each
 * maker's price was pre-filled for exactly those).
 */
export const PartnerAmendEstimateRequestReq = z
  .object({
    style_text: z.string().max(2000).nullable().optional(),
    material: z.string().max(200).nullable().optional(),
    size: z.string().max(200).nullable().optional(),
    complexity: z.enum(["simple", "moderate", "complex"]).nullable().optional(),
    finishes: z.array(z.string().min(1).max(100)).max(20).nullable().optional(),
    note: z.string().max(2000).nullable().optional(),
    reference_media_ids: z.array(z.string().min(1)).max(10).nullable().optional(),
  })
  .strict()
export type PartnerAmendEstimateRequestReq = z.infer<typeof PartnerAmendEstimateRequestReq>

/**
 * #2753 S2d — which maker's estimate the producer takes.
 * S2e — and how they pay: a deposit (`deposit_pct`, default 50) now and the
 * balance later, or in full. The maker gets the job once the money is in.
 */
export const PartnerAcceptEstimateReq = z.object({
  response_id: z.string().min(1),
  payment_mode: z.enum(["deposit", "full"]).optional(),
  deposit_pct: z.number().int().min(1).max(99).optional(),
})
export type PartnerAcceptEstimateReq = z.infer<typeof PartnerAcceptEstimateReq>
