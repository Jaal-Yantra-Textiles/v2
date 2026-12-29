import { z } from "@medusajs/framework/zod"

/**
 * #3095 — the maker reports a quality problem on their own completed run and
 * says whose fault it was (required for them); staff can see and correct it.
 * The producer who hired them reports pieces that failed after they passed the
 * work: always the maker's work, so `fault` is left out.
 */
export const partnerRecordRunQualityFailureSchema = z.object({
  quantity: z.number().int().positive(),
  fault: z.enum(["maker", "not_maker"]).optional(),
  reason: z.string().trim().min(3).max(500),
  notes: z.string().trim().max(2000).optional(),
  photos: z.array(z.string().url()).max(20).optional(),
})
export type PartnerRecordRunQualityFailureReq = z.infer<typeof partnerRecordRunQualityFailureSchema>
