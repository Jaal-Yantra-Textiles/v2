import { z } from "@medusajs/framework/zod"

export const AdminConfirmHandmadeShawlReq = z
  .object({
    handmade: z.boolean(),
    /** How we know, e.g. "seen at the workshop". */
    note: z.string().trim().max(500).nullish(),
  })
  .strict()

export type AdminConfirmHandmadeShawlReqType = z.infer<typeof AdminConfirmHandmadeShawlReq>
