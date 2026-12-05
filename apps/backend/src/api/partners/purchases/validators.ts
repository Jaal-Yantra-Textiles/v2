import { z } from "@medusajs/framework/zod"

/**
 * #2732 S1 — a producer orders materials from a supplier partner.
 *
 * No location fields: goods go to the producer's own warehouse and come from
 * the supplier's, both resolved server-side. No payment terms: the supplier is
 * credited only after receipt and our quality check.
 */
export const partnerCreatePurchaseSchema = z.object({
  supplier_partner_id: z.string().min(1),
  order_lines: z
    .array(
      z.object({
        inventory_item_id: z.string().min(1),
        quantity: z.number().positive(),
        price: z.number().nonnegative(),
      })
    )
    .min(1),
  currency_code: z.string().length(3).optional(),
  expected_delivery_date: z.coerce.date().optional(),
  notes: z.string().max(2000).optional(),
})

export type PartnerCreatePurchaseReq = z.infer<typeof partnerCreatePurchaseSchema>

export const partnerListPurchasesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
})

export type PartnerListPurchasesQuery = z.infer<typeof partnerListPurchasesQuerySchema>
