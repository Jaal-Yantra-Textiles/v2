import { z } from "zod"

export const AdminResolveDeliveryClaimReq = z.object({
  status: z.enum(["accepted", "declined"]),
  note: z.string().max(2000).optional(),
})
