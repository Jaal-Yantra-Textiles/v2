import { z } from "@medusajs/framework/zod"

/** #3090 — a dedicated store's JYT network switches, as it reports them. */
export const LinkNetworkStatusSchema = z.object({
  share_products: z.boolean(),
  report_sales: z.boolean(),
}).strict()
export type LinkNetworkStatusBody = z.infer<typeof LinkNetworkStatusSchema>
