import { z } from "@medusajs/framework/zod"

/**
 * #2732 S1 — a producer orders materials from a supplier partner.
 *
 * No location fields: goods go to the producer's own warehouse (or, with
 * `deliver_to`, the maker's) and come from the supplier's, all resolved
 * server-side. No payment terms: the supplier is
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
  /**
   * #3062 slice 3 — deliver straight to a maker working one of your jobs on
   * this design, not to your own warehouse. The maker's warehouse is looked up
   * here; you never send a location. `run_id` only when that maker has more
   * than one open job of yours on the design.
   */
  deliver_to: z
    .object({
      maker_partner_id: z.string().min(1),
      design_id: z.string().min(1),
      run_id: z.string().min(1).optional(),
    })
    .optional(),
  /**
   * Which of your designs this fabric is for. It then shows in that design's
   * finished price, and can be paid on one bill with the maker's work.
   */
  design_id: z.string().min(1).optional(),
})

export type PartnerCreatePurchaseReq = z.infer<typeof partnerCreatePurchaseSchema>

export const partnerListPurchasesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
})

export type PartnerListPurchasesQuery = z.infer<typeof partnerListPurchasesQuerySchema>
