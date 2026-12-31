import { z } from "@medusajs/framework/zod"

import { BLOCK_STATUSES } from "../../../../websites/[id]/pages/[pageId]/blocks/validators"

/**
 * Staff changing one block of a partner's page. `type` is left out on purpose:
 * a block that should be something else is a new block, not an edit.
 */
export const adminUpdatePageBlockSchema = z
  .strictObject({
    replace_text: z
      .array(z.strictObject({ find: z.string().min(3).max(4000), replace: z.string().max(4000) }))
      .min(1)
      .max(20)
      .optional(),
    content: z.record(z.string(), z.unknown()).optional(),
    order: z.number().int().min(0).optional(),
    status: z.enum(BLOCK_STATUSES).optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), { message: "Send at least one change." })
  .refine((b) => !(b.replace_text && b.content), {
    message: "Send replace_text or content, not both: they change the same words.",
  })
export type AdminUpdatePageBlockBody = z.infer<typeof adminUpdatePageBlockSchema>
