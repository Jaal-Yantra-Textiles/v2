import { z } from "@medusajs/framework/zod"

export const AdminOrderCashHolderSchema = z.object({ held_by: z.enum(["jyt", "seller"]) }).strict()
export type AdminOrderCashHolder = z.infer<typeof AdminOrderCashHolderSchema>
