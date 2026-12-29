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

/** #2947 — how many stages one send may carry. */
export const MAX_STAGES_PER_BATCH = 6

/**
 * #2947 — several stages (stitching, then embroidery, …) sent together from
 * one form. Each stage is exactly one estimate request, as above; the only
 * new thing is `after_stage`, for a stage that waits for an EARLIER STAGE OF
 * THIS SAME SEND (which has no id yet). `after_request_id` still names a
 * request that already exists.
 */
export const PartnerCreateEstimateRequestBatchReq = z
  .object({
    stages: z
      .array(
        PartnerCreateEstimateRequestReq.extend({
          /** 0-based index, in `stages`, of the stage this one comes after. */
          after_stage: z.number().int().min(0).optional().nullable(),
        })
      )
      .min(1)
      .max(MAX_STAGES_PER_BATCH),
  })
  .superRefine((body, ctx) => {
    body.stages.forEach((stage, i) => {
      if (stage.after_stage == null) return
      if (stage.after_request_id) {
        ctx.addIssue({
          code: "custom",
          path: ["stages", i, "after_stage"],
          message: "A stage comes after one earlier stage: give after_stage or after_request_id, not both",
        })
      }
      if (stage.after_stage >= i) {
        ctx.addIssue({
          code: "custom",
          path: ["stages", i, "after_stage"],
          message: "A stage can only come after a stage listed before it",
        })
      }
    })
  })
export type PartnerCreateEstimateRequestBatchReq = z.infer<typeof PartnerCreateEstimateRequestBatchReq>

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
  /** The maker's steps, task template ids in order (JYT's or yours). Leave out for the defaults. */
  task_template_ids: z.array(z.string().min(1)).min(1).max(30).optional(),
  /**
   * Fabric to pay for on the SAME bill: this design's unpaid JYT material
   * lines, and your unpaid purchases from other partners (they are then sent
   * straight to this maker). With a deposit, all of the fabric is due now.
   */
  jyt_material_line_ids: z.array(z.string().min(1)).max(50).optional(),
  purchase_ids: z.array(z.string().min(1)).max(50).optional(),
})
export type PartnerAcceptEstimateReq = z.infer<typeof PartnerAcceptEstimateReq>
