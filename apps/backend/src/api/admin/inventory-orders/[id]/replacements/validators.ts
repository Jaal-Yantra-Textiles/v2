import { z } from "@medusajs/framework/zod"

/**
 * #2732 S1c-b — buy a failed purchase again from another supplier, with the
 * money already paid. Business rules (latest check failed with "replace", at
 * most two replacements, another supplier, no dearer than the original) live
 * in the workflow so the MCP tool gets them too.
 */
export const replaceProducerPurchaseSchema = z.object({
  supplier_partner_id: z.string().min(1),
  order_lines: z
    .array(
      z.object({
        inventory_item_id: z.string().min(1),
        quantity: z.number().positive(),
        price: z.number().min(0),
      })
    )
    .min(1),
  expected_delivery_date: z.coerce.date().optional(),
  notes: z.string().max(2000).optional(),
})

export type ReplaceProducerPurchaseReq = z.infer<typeof replaceProducerPurchaseSchema>
