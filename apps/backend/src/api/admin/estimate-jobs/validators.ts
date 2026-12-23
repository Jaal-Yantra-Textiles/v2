import { z } from "@medusajs/framework/zod"

/** #2753 QC — JYT's verdict on a maker's job: on the producer's behalf, or a partial credit. */
export const adminEstimateJobCheckSchema = z
  .object({
    result: z.enum(["passed", "failed"]),
    outcome: z.enum(["partial_credit"]).optional(),
    credit_amount: z.number().positive().optional(),
    notes: z.string().trim().max(2000).optional(),
    photos: z.array(z.string().url()).max(20).optional(),
  })
  .refine((b) => b.outcome !== "partial_credit" || (b.result === "failed" && b.credit_amount != null), {
    message: "A partial credit is a failed check with a credit_amount",
  })

export type AdminEstimateJobCheckReq = z.infer<typeof adminEstimateJobCheckSchema>

export const adminListEstimateJobsQuerySchema = z.object({
  /** awaiting_payment · with_maker · awaiting_check · rework · checked · cancelled */
  state: z.enum(["awaiting_payment", "with_maker", "awaiting_check", "rework", "checked", "cancelled"]).optional(),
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
