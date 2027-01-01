import { z } from "zod"

import { MAX_MAKERS_PER_REQUEST } from "../../../../../modules/design_inquiry/lib/estimate"
import { SHRINKAGE_TEST, WASHING } from "../../../../../modules/design_inquiry/lib/request-details"
import { FABRIC_MODES } from "../../../../../modules/design_inquiry/lib/fabric-options"
import { MATERIAL_SOURCES } from "../../../../../modules/design_inquiry/lib/sample"

/**
 * #2753 S2c — what a producer asks makers to price. Facets, not prose, so the
 * ask can be compared and remembered (S2e).
 */
const RequestSizesSchema = z
  .array(z.object({ label: z.string().trim().min(1).max(40), pieces: z.number().int().positive().max(100000) }).strip())
  .max(20)
  .optional()
  .nullable()

export const EstimateFacetsSchema = z.object({
  /** A technique slug, as on rate cards (e.g. "hand_embroidery"). */
  technique: z.string().min(2).max(64),
  style_text: z.string().max(2000).optional().nullable(),
  material: z.string().max(200).optional().nullable(),
  size: z.string().max(200).optional().nullable(),
  quantity: z.number().int().positive().max(100000),
  complexity: z.enum(["simple", "moderate", "complex"]).optional().nullable(),
  finishes: z.array(z.string().min(1).max(100)).max(20).optional().nullable(),
  /** What it is made from. Makers are shown the name and the metres only. */
  materials: z
    .array(
      z.object({
        inventory_item_id: z.string().min(1).optional().nullable(),
        name: z.string().trim().min(1).max(200),
        metres_per_piece: z.number().positive().max(1000).optional().nullable(),
        source: z.enum(MATERIAL_SOURCES),
        /** With `fabric_mode: "each"`: how many of the sample's pieces are made in this fabric. They add up to `quantity`. */
        pieces: z.number().int().positive().max(100).optional().nullable(),
      })
    )
    .max(20)
    .optional()
    .nullable(),
  /** Pieces of each of the design's sizes. They add up to `quantity`. */
  sizes: RequestSizesSchema,
  /** Sample only: the full order's sizes. They add up to `full_quantity`. */
  full_sizes: RequestSizesSchema,
  washing: z.enum(WASHING).optional().nullable(),
  shrinkage_test: z.enum(SHRINKAGE_TEST).optional().nullable(),
  sends_reference_piece: z.boolean().optional().nullable(),
})

/** One size on the design, or the measurements of one that has none. In centimetres. */
export const PartnerAddDesignSizeReq = z
  .object({
    size_label: z.string().trim().min(1).max(40),
    measurements: z.record(z.string().trim().min(1).max(60), z.number().positive().max(1000)).optional().nullable(),
  })
  .strict()
export type PartnerAddDesignSizeReq = z.infer<typeof PartnerAddDesignSizeReq>

export const PartnerCreateEstimateRequestReq = z.object({
  maker_ids: z.array(z.string().min(1)).min(1).max(MAX_MAKERS_PER_REQUEST),
  facets: EstimateFacetsSchema,
  note: z.string().max(2000).optional().nullable(),
  /** Photos of THIS design to show the makers (validated server-side). */
  reference_media_ids: z.array(z.string().min(1)).max(10).optional().nullable(),
  /** #2935 — an earlier estimate request on this design this stage comes after. */
  after_request_id: z.string().min(1).optional().nullable(),
  /** `sample`: `facets.quantity` is the sample's; makers price the full order too. */
  purpose: z.enum(["production", "sample"]).optional(),
  full_quantity: z.number().int().positive().max(100000).optional().nullable(),
  /** Sample only: `facets.materials` are a choice. The producer picks one before accepting; they are never added up. */
  pick_one_fabric: z.boolean().optional().nullable(),
  /** JYT inspects the pieces before they reach the producer, for a fee. Off unless asked for. */
  jyt_inspection: z.boolean().optional().nullable(),
  /**
   * Sample only. `pick_one`: the same as `pick_one_fabric`. `each`: the sample is
   * made once in each fabric, `materials[].pieces` of it, at one maker price a
   * piece; the full order's fabric is chosen when it is approved.
   */
  fabric_mode: z.enum(FABRIC_MODES).optional().nullable(),
  /** Sample only: the maker's full-order price it comes before. That price then waits, and an unpaid acceptance is taken back. */
  instead_of_response_id: z.string().min(1).optional().nullable(),
})
export type PartnerCreateEstimateRequestReq = z.infer<typeof PartnerCreateEstimateRequestReq>

/** Staff send for a producer, but never take back a price the producer accepted. */
export const StaffCreateEstimateRequestReq = PartnerCreateEstimateRequestReq.extend({
  /** Refused, never dropped: without it the sample would go out and the full order's price would not wait. */
  instead_of_response_id: z
    .null({ message: "Only the producer can put a sample before a price they already have. Leave instead_of_response_id out" })
    .optional(),
})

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
      if (stage.pick_one_fabric || (stage.fabric_mode ?? "all") !== "all") {
        ctx.addIssue({ code: "custom", path: ["stages", i, stage.pick_one_fabric ? "pick_one_fabric" : "fabric_mode"], message: "The fabrics to choose from belong to the first stage" })
      }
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
        return
      }
      const before = body.stages[stage.after_stage]
      if (before?.jyt_inspection) {
        ctx.addIssue({
          code: "custom",
          path: ["stages", stage.after_stage, "jyt_inspection"],
          message: "JYT inspects the finished pieces, so the inspection goes with the last maker",
        })
      }
      // Not a stage number at all (-1, 0.5): refused by the field's own rule.
      if (!before) return
      if ((stage.purpose ?? "production") !== (before.purpose ?? "production") || (stage.full_quantity ?? null) !== (before.full_quantity ?? null)) {
        ctx.addIssue({
          code: "custom",
          path: ["stages", i, "purpose"],
          message: "Every stage must be for the same thing: all for the sample of one order, or all for the full order",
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
    sizes: RequestSizesSchema,
    full_sizes: RequestSizesSchema,
    washing: z.enum(WASHING).nullable().optional(),
    shrinkage_test: z.enum(SHRINKAGE_TEST).nullable().optional(),
    sends_reference_piece: z.boolean().nullable().optional(),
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
  /** What the producer was shown for this maker's work. Refused when it is no longer that. */
  expected_amount: z.number().positive().optional(),
  /** The maker's own fabric instead of the one on the request: `maker_fabric.offer_id` on their estimate. */
  maker_fabric_offer_id: z.string().min(1).optional(),
  /** Send true once the courier terms (GET .../courier-estimate) were shown. */
  courier_terms_shown: z.boolean().optional(),
  /** What the producer was shown for JYT's inspection, 0 for none. Refused when it is no longer that. */
  expected_inspection_amount: z.number().nonnegative().optional(),
})
export type PartnerAcceptEstimateReq = z.infer<typeof PartnerAcceptEstimateReq>

/** The request as it stands in the form, to say what the inspection would cost. */
export const PartnerInspectionPriceReq = z
  .object({
    purpose: z.enum(["production", "sample"]).optional(),
    quantity: z.number().int().positive().max(100000),
    materials: EstimateFacetsSchema.shape.materials,
    after_request_id: z.string().min(1).optional().nullable(),
    makers: z
      .array(z.object({ maker_id: z.string().min(1), price: z.number().positive().max(100000000).optional().nullable() }).strict())
      .max(MAX_MAKERS_PER_REQUEST),
  })
  .strict()
export type PartnerInspectionPriceReq = z.infer<typeof PartnerInspectionPriceReq>

/** The producer wants JYT to inspect the pieces, or not after all. */
export const PartnerSetInspectionReq = z.object({ wanted: z.boolean() }).strict()
export type PartnerSetInspectionReq = z.infer<typeof PartnerSetInspectionReq>

/** Which of the request's fabrics the sample is made from. */
export const PartnerPickSampleFabricReq = z.object({ inventory_item_id: z.string().min(1) }).strict()
export type PartnerPickSampleFabricReq = z.infer<typeof PartnerPickSampleFabricReq>

/** Take a request back. The reason, when given, is shown to the makers asked. */
export const PartnerCancelEstimateRequestReq = z
  .object({ reason: z.string().trim().max(500).optional().nullable() })
  .strict()
export type PartnerCancelEstimateRequestReq = z.infer<typeof PartnerCancelEstimateRequestReq>

/** After checking the sample: go on with the full order, or stop. The note goes to the makers. */
export const PartnerDecideSampleReq = z
  .object({
    decision: z.enum(["approve", "stop"]),
    notes: z.string().trim().max(2000).optional().nullable(),
    /** Approving a sample made in each fabric: the one the full order is made in. Not one that failed. */
    fabric_id: z.string().min(1).optional().nullable(),
  })
  .strict()
export type PartnerDecideSampleReq = z.infer<typeof PartnerDecideSampleReq>

/** JYT staff set the one-time pattern cost on one maker's answer. */
export const StaffSetPatternFeeReq = z
  .object({ response_id: z.string().min(1), pattern_fee: z.number().int().nonnegative().max(1000000) })
  .strict()
export type StaffSetPatternFeeReq = z.infer<typeof StaffSetPatternFeeReq>
