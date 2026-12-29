import { z } from "@medusajs/framework/zod"

/**
 * #3062 — a seller buys pieces from a maker they have an agreement with, sent
 * to the seller's own address. The price, the maker and who pays the maker
 * come from the agreement on JYT, never from here.
 */
export const PartnerStockOrderSchema = z.object({
  item_id: z.string().trim().min(1).max(64),
  quantity: z.number().int().positive().max(10_000),
  /** Your own key for this purchase: sending it again changes nothing. */
  reference: z.string().trim().regex(/^[a-zA-Z0-9_-]{4,40}$/).optional(),
  to: z.object({
    name: z.string().trim().min(1).max(120),
    phone: z.string().trim().min(5).max(20),
    address_1: z.string().trim().min(1).max(255),
    address_2: z.string().trim().max(255).optional(),
    city: z.string().trim().min(1).max(100),
    state: z.string().trim().min(1).max(100),
    pincode: z.string().trim().min(3).max(12),
    country: z.string().trim().max(60).optional(),
  }).strict(),
}).strict()
export type PartnerStockOrderBody = z.infer<typeof PartnerStockOrderSchema>

/** GET /partners/maker-stock-orders/quote: what buying these pieces would cost. */
export const PartnerStockOrderQuoteSchema = z.object({
  item_id: z.string().trim().min(1).max(64),
  quantity: z.coerce.number().int().positive().max(10_000),
})
export type PartnerStockOrderQuoteQuery = z.infer<typeof PartnerStockOrderQuoteSchema>
