import { z } from "@medusajs/framework/zod"

/**
 * #3090 — a dedicated store's full set of products it shares with JYT.
 * Each product is checked again in `cleanSharedProduct`; this only bounds the size.
 */
export const LinkListingsPushSchema = z.object({
  products: z.array(z.record(z.string(), z.any())).max(500),
}).strict()
export type LinkListingsPushBody = z.infer<typeof LinkListingsPushSchema>

export const LinkListingsWithdrawSchema = z.object({}).strict()
