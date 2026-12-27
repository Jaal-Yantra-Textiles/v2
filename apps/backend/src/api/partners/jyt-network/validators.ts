import { z } from "@medusajs/framework/zod"

/** #3090 — the seller turns their JYT network switches on or off. Either may be left out. */
export const PartnerJytNetworkSchema = z.object({
  share_products: z.boolean().optional(),
  report_sales: z.boolean().optional(),
}).strict()
export type PartnerJytNetworkBody = z.infer<typeof PartnerJytNetworkSchema>
