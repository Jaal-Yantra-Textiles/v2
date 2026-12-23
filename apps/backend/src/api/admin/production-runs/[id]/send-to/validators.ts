import { z } from "@medusajs/framework/zod"

/**
 * Where a finished run's goods are sent. `kind: null` clears it.
 * - "location": `location_id` (a stock location) is required.
 * - "customer": the goods go to an order's shipping address; `order_id`
 *   defaults to the run's own order.
 */
export const ProductionRunSendToSchema = z.object({
  /** "none" is the same as null: for callers that can only send a string. */
  kind: z.enum(["location", "customer", "none"]).nullable(),
  location_id: z.string().trim().min(1).nullable().optional(),
  order_id: z.string().trim().min(1).nullable().optional(),
})

export type ProductionRunSendToBody = z.infer<typeof ProductionRunSendToSchema>
