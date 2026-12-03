import { z } from "@medusajs/framework/zod"

/**
 * #2732 S1c — our quality check on a producer's purchase.
 * Detailed rules (outcome required on fail, credit only with partial_credit,
 * credit below the order) live in the workflow, so the MCP tool gets them too.
 */
export const recordQualityCheckSchema = z.object({
  result: z.enum(["passed", "failed"]),
  outcome: z.enum(["replace", "partial_credit"]).optional(),
  credit_amount: z.number().positive().optional(),
  notes: z.string().max(4000).optional(),
  photos: z.array(z.string().url()).max(20).optional(),
})

export type RecordQualityCheckReq = z.infer<typeof recordQualityCheckSchema>
