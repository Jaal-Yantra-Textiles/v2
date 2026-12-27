import { z } from "@medusajs/framework/zod"

/** #3062 — a seller's server takes in a delivered stock order (no `added`), then says how adding it went. */
export const LinkStockReceivedSchema = z.object({
  id: z.string().trim().min(1).max(64),
  added: z.boolean().optional(),
  note: z.string().trim().max(500).optional(),
}).strict()
export type LinkStockReceivedBody = z.infer<typeof LinkStockReceivedSchema>
