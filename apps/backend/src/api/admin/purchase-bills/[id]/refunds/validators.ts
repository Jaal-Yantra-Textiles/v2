import { z } from "@medusajs/framework/zod"

import { REFUND_METHODS } from "../../../../../workflows/inventory_orders/producer-purchase-remedy"

/**
 * #2732 S1c-b — record money ALREADY sent back to a producer. Nothing is sent
 * from here; the amount may not exceed what is due back on the bill.
 */
export const recordBillRefundSchema = z.object({
  amount: z.number().positive(),
  method: z.enum(REFUND_METHODS),
  reference: z.string().max(200).optional(),
  notes: z.string().max(2000).optional(),
})

export type RecordBillRefundReq = z.infer<typeof recordBillRefundSchema>
