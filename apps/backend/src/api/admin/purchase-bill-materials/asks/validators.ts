import { z } from "@medusajs/framework/zod"

export const adminMaterialAskSchema = z
  .object({
    answer: z.string().trim().min(1).max(2000).optional(),
    close: z.boolean().optional(),
  })
  .refine((b) => !!b.answer || b.close === true, { message: "Write an answer, or close the question." })

export type AdminMaterialAskReq = z.infer<typeof adminMaterialAskSchema>
