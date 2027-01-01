import { z } from "zod"

/**
 * `POST /admin/designs/orders/:lineItemId/send`
 *
 * - `preview`   true → return who it would go to, the subject, the lines and
 *               the amounts, and send nothing.
 * - `to_email`  optional, and only ever a CHECK: it must be the email of the
 *               customer attached to the order, or the send is refused. It
 *               cannot redirect a buyer's order to another address.
 */
export const SendDesignOrderSchema = z
  .object({
    preview: z.boolean().optional(),
    to_email: z.string().trim().email().max(320).optional(),
  })
  .strict()

export type SendDesignOrder = z.infer<typeof SendDesignOrderSchema>
