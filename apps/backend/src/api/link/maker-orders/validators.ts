import { z } from "@medusajs/framework/zod"

/**
 * #3062 — what an instance may send about a maker order. Note what is NOT
 * here: no partner id, no maker, no price and no ship-from. The partner comes
 * from the link token; the maker, the price and the ship-from come from the
 * agreement on JYT.
 */
const address = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(5).max(20),
  email: z.string().email().optional(),
  address_1: z.string().trim().min(1).max(255),
  address_2: z.string().trim().max(255).optional(),
  city: z.string().trim().min(1).max(100),
  state: z.string().trim().min(1).max(100),
  pincode: z.string().trim().min(3).max(12),
  country: z.string().trim().max(60).optional(),
}).strict()

export const LinkMakerOrderSchema = z.object({
  reference_id: z.string().trim().min(1).max(64),
  display_ref: z.string().trim().max(40).optional(),
  /** The PayU txnid of the buyer's payment, when it went through the JYT link. JYT checks it; it is not trusted. */
  payment_txnid: z.string().trim().min(1).max(64).optional(),
  /** Cash on delivery: rupees the courier collects from the buyer. Leave out for a paid order. */
  cod_amount: z.number().positive().max(500_000).optional(),
  /** `stock`: the seller buys pieces for themselves; `to` is their own address. Default: a buyer's order. */
  purpose: z.enum(["buyer_order", "stock"]).optional(),
  to: address,
  lines: z.array(
    z.object({
      item_id: z.string().trim().min(1).max(64),
      quantity: z.number().int().positive().max(10_000),
    }).strict()
  ).min(1).max(100),
}).strict()
export type LinkMakerOrderBody = z.infer<typeof LinkMakerOrderSchema>

export const LinkMakerOrderCancelSchema = z.object({
  reference_id: z.string().trim().min(1).max(64),
}).strict()
export type LinkMakerOrderCancelBody = z.infer<typeof LinkMakerOrderCancelSchema>

/** #3062 — the seller's server says the buyer returned what the maker shipped. */
export const LinkMakerOrderReturnSchema = z.object({
  reference_id: z.string().trim().min(1).max(64),
  reason: z.string().trim().max(500).optional(),
}).strict()
export type LinkMakerOrderReturnBody = z.infer<typeof LinkMakerOrderReturnSchema>
