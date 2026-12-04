import { z } from "@medusajs/framework/zod"

import { TECHNIQUE_SLUGS } from "../../../modules/partner_capability/lib/techniques"

/** #2753 S2b — find a maker. At least one filter: an empty search would list every maker's prices. */
export const PartnerSearchMakersQuery = z
  .object({
    technique: z.enum(TECHNIQUE_SLUGS).optional(),
    material: z.string().trim().min(1).max(100).optional(),
    product_type: z.string().trim().min(1).max(100).optional(),
    q: z.string().trim().min(1).max(200).optional(),
    quantity: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(50).optional(),
  })
  .refine((v) => !!(v.technique || v.material || v.product_type || v.q), {
    message: "Say what you need made: a technique, material, product type or search text",
  })
export type PartnerSearchMakersQuery = z.infer<typeof PartnerSearchMakersQuery>
