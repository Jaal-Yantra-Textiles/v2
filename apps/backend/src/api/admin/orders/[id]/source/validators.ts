import { z } from "zod"

export const AdminOrderReferenceReq = z.object({
  name: z.string().min(1).max(200),
  note: z.string().max(1000).optional(),
})
