import { z } from "@medusajs/framework/zod"

import { ESTIMATE_JOB_STATES } from "../../../modules/inventory_orders/lib/purchase-bill-job"

/** #2753 QC — JYT's verdict on a maker's job: on the producer's behalf, or a partial credit. */
export const adminEstimateJobCheckSchema = z
  .object({
    result: z.enum(["passed", "failed"]),
    outcome: z.enum(["partial_credit"]).optional(),
    credit_amount: z.number().positive().optional(),
    notes: z.string().trim().max(2000).optional(),
    photos: z.array(z.string().url()).max(20).optional(),
    /** A sample made in several fabrics: whose pieces failed. The others count as good. */
    failed_fabric_ids: z.array(z.string().min(1)).max(20).optional(),
    /** Failed without `partial_credit`: those pieces are made again (default), or their price comes back. */
    failed_remedy: z.enum(["redo", "credit"]).optional(),
  })
  .refine((b) => b.outcome !== "partial_credit" || (b.result === "failed" && b.credit_amount != null), {
    message: "A partial credit is a failed check with a credit_amount",
  })

/** JYT's report on pieces the producer paid us to inspect. */
export const adminInspectionReportSchema = z
  .object({
    result: z.enum(["passed", "failed"]),
    /** What we saw. The producer reads it. */
    notes: z.string().trim().min(3).max(2000),
    photos: z.array(z.string().url()).min(1).max(20),
    measurements: z
      .array(
        z
          .object({
            what: z.string().trim().min(1).max(100),
            asked: z.number().nonnegative().max(100000).nullable().default(null),
            found: z.number().nonnegative().max(100000),
            unit: z.string().trim().min(1).max(20).default("cm"),
          })
          .strict()
      )
      .max(50)
      .default([]),
  })
  .strict()

export type AdminInspectionReportReq = z.infer<typeof adminInspectionReportSchema>

/** JYT decides whose mistake a failed sample is; both sides read the reason. */
export const adminSampleFaultDecisionSchema = z
  .object({ maker_at_fault: z.boolean(), reason: z.string().trim().min(3).max(2000) })
  .strict()

export type AdminSampleFaultDecisionReq = z.infer<typeof adminSampleFaultDecisionSchema>

export type AdminEstimateJobCheckReq = z.infer<typeof adminEstimateJobCheckSchema>

export const adminListEstimateJobsQuerySchema = z.object({
  state: z.enum(ESTIMATE_JOB_STATES).optional(),
  buyer_partner_id: z.string().optional(),
  maker_partner_id: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50).optional(),
})

export const adminCancelBillLinkSchema = z.object({
  payment_id: z.string().optional(),
  reason: z.string().trim().min(3).max(500),
})

export type AdminCancelBillLinkReq = z.infer<typeof adminCancelBillLinkSchema>

/** Founder 2026-12-23 — waive the step a producer's bill is asking for. */
export const adminWaiveBillStepSchema = z
  .object({
    reason: z.string().trim().min(3).max(500),
    preview: z.boolean().optional(),
    /** Everything still owed, in one row, instead of only the step due next. */
    whole: z.boolean().optional(),
  })
  .strict()

export type AdminWaiveBillStepReq = z.infer<typeof adminWaiveBillStepSchema>
