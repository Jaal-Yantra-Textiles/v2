import { z } from "@medusajs/framework/zod"

export const AdminAddRunStepsReq = z
  .object({
    /** Task template ids in order (JYT's, or the run partner's own). Leave out for JYT's defaults. */
    template_ids: z.array(z.string().min(1)).min(1).max(30).optional(),
  })
  .strict()
export type AdminAddRunStepsReq = z.infer<typeof AdminAddRunStepsReq>
