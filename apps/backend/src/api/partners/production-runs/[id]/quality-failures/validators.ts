import { z } from "@medusajs/framework/zod"

/**
 * #3095 — the maker reports a quality problem on their own completed run.
 * They say whose fault it was; staff can see and correct it.
 */
export const partnerRecordRunQualityFailureSchema = z.object({
  quantity: z.number().int().positive(),
  fault: z.enum(["maker", "not_maker"]),
  reason: z.string().trim().min(3).max(500),
  notes: z.string().trim().max(2000).optional(),
  photos: z.array(z.string().url()).max(20).optional(),
})
export type PartnerRecordRunQualityFailureReq = z.infer<typeof partnerRecordRunQualityFailureSchema>
