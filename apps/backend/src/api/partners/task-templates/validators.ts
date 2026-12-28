import { z } from "@medusajs/framework/zod"

/** A partner's own task template (a production step). */
export const PartnerCreateTaskTemplateReq = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).nullish(),
    priority: z.enum(["low", "medium", "high"]).optional(),
    /** Minutes. */
    estimated_duration: z.number().int().min(0).max(525600).nullish(),
    category_id: z.string().min(1).nullish(),
  })
  .strict()
export type PartnerCreateTaskTemplateReq = z.infer<typeof PartnerCreateTaskTemplateReq>

export const PartnerUpdateTaskTemplateReq = PartnerCreateTaskTemplateReq.partial().strict()
export type PartnerUpdateTaskTemplateReq = z.infer<typeof PartnerUpdateTaskTemplateReq>
