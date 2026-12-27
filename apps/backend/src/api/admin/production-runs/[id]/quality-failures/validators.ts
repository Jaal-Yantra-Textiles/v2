import { z } from "@medusajs/framework/zod"

/** #3095 — a quality failure on a completed run. Staff may record either fault. */
export const adminRecordRunQualityFailureSchema = z.object({
  quantity: z.number().int().positive(),
  fault: z.enum(["maker", "not_maker"]),
  reason: z.string().trim().min(3).max(500),
  notes: z.string().trim().max(2000).optional(),
  photos: z.array(z.string().url()).max(20).optional(),
})
export type AdminRecordRunQualityFailureReq = z.infer<typeof adminRecordRunQualityFailureSchema>

/**
 * What staff decide once rework did not settle it: another rework try (at
 * most two in all), settle it against the maker (held part first, the rest
 * owed), or waive it.
 */
export const adminResolveRunQualityFailureSchema = z.object({
  action: z.enum(["rework_again", "rework_failed", "waive", "fault_is_maker"]),
})
export type AdminResolveRunQualityFailureReq = z.infer<typeof adminResolveRunQualityFailureSchema>
