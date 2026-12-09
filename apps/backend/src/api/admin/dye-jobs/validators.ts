import { z } from "@medusajs/framework/zod"

export const AdminCreateDyeJobReq = z
  .object({
    input_inventory_item_id: z.string().min(1),
    metres: z.number().positive(),
    from_location_id: z.string().min(1),
    dyer_partner_id: z.string().min(1),
    target_color: z.string().trim().min(1),
    rate_per_m: z.number().min(0).default(0),
    batch_fee: z.number().min(0).default(0),
    return_to_origin: z.boolean().default(true),
    output_inventory_item_id: z.string().min(1).optional(),
    notes: z.string().max(2000).optional(),
  })
  .strict()
export type AdminCreateDyeJobReq = z.infer<typeof AdminCreateDyeJobReq>

export const AdminDyeJobCheckReq = z
  .object({
    result: z.enum(["pass", "fail"]),
    note: z.string().max(2000).optional(),
  })
  .strict()
export type AdminDyeJobCheckReq = z.infer<typeof AdminDyeJobCheckReq>

/** Retry the swap; takes nothing. */
export const AdminDyeJobSettleReq = z.object({}).strict()
export type AdminDyeJobSettleReq = z.infer<typeof AdminDyeJobSettleReq>
