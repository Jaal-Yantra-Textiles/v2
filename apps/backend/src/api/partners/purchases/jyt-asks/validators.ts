import { z } from "@medusajs/framework/zod"

/** Either one of the materials JYT lists for asking, or the fabric in the producer's words. */
export const partnerCreateMaterialAskSchema = z
  .object({
    inventory_item_id: z.string().min(1).optional(),
    fabric: z.string().trim().min(1).max(200).optional(),
    design_id: z.string().min(1).optional(),
    quantity: z.number().positive().max(100000),
    needed_by: z.string().date("needed_by: a date like 2027-02-01").optional(),
    note: z.string().trim().max(2000).optional(),
  })
  .refine((b) => !!b.inventory_item_id !== !!b.fabric, { message: "Choose a fabric from the list, or describe one.", path: ["fabric"] })

export type PartnerCreateMaterialAskReq = z.infer<typeof partnerCreateMaterialAskSchema>
