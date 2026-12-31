import { z } from "@medusajs/framework/zod"

/** What the courier charged JYT for one booking, in rupees. 0 takes it off the bill. */
export const courierCostSchema = z
  .object({ amount: z.number().nonnegative().max(500_000), notes: z.string().trim().max(500).optional() })
  .strict()
export type CourierCostReq = z.infer<typeof courierCostSchema>
