import { z } from "@medusajs/framework/zod"

/**
 * #2949: who pays the freight on a run's goods transfer. The SAME fields on
 * the admin and the partner transfer routes (founder 2026-12-25: partners
 * choose too). Delhivery B2B only; any other carrier or account refuses them
 * (the lane router), never ignores them.
 *
 *  - `freight_mode` left out: the freight comes off our account.
 *  - "fod": the consignee pays on delivery (to-pay). "fop": paid at pickup.
 *  - `billing_address`: who the freight is billed to; needed, complete, with
 *    `freight_mode`. On "fod" with no gst_number or pan, the consignee's
 *    GSTIN is read from our records (a business buyer's own on the customer
 *    leg, never JYT's); none found = refused before anything is booked.
 */
export const transferFreightFields = {
  freight_mode: z.enum(["fod", "fop"]).optional(),
  billing_address: z
    .object({
      name: z.string().trim(),
      company: z.string().trim(),
      consignor: z.string().trim(),
      address: z.string().trim(),
      city: z.string().trim(),
      state: z.string().trim(),
      pincode: z.string().trim(),
      phone: z.string().trim(),
      gst_number: z.string().trim().max(20),
      pan: z.string().trim().max(15),
    })
    .partial()
    .optional(),
}
