import { z } from "@medusajs/framework/zod"

export const ProductionRunNotifyCustomerSchema = z.object({
  /** Send again even though this order line's email already went or is queued. */
  force: z.boolean().optional(),
})

export type ProductionRunNotifyCustomerBody = z.infer<typeof ProductionRunNotifyCustomerSchema>
