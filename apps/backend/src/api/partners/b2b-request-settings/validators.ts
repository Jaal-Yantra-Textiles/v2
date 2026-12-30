import { z } from "@medusajs/framework/zod"

export const PartnerB2bRequestSettings = z
  .object({ store_id: z.string().min(1), receives_b2b_requests: z.boolean() })
  .strict()
export type PartnerB2bRequestSettingsType = z.infer<typeof PartnerB2bRequestSettings>
