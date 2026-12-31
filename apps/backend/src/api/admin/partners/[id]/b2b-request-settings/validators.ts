import { z } from "@medusajs/framework/zod"

export const AdminB2bRequestSettingsReq = z
  .object({
    store_id: z.string().min(1),
    /** JYT lets this shop take buying requests. Without it the partner has no switch. */
    allowed: z.boolean().optional(),
    /** The shop's own switch. */
    receives_b2b_requests: z.boolean().optional(),
  })
  .strict()
  .refine((b) => b.allowed !== undefined || b.receives_b2b_requests !== undefined, {
    message: "Send allowed or receives_b2b_requests",
  })
export type AdminB2bRequestSettingsReqType = z.infer<typeof AdminB2bRequestSettingsReq>
