import { z } from "@medusajs/framework/zod"

export const applyOrderCreditSchema = z.object({
  /** The credit in major units (30 for A$30). */
  amount: z.number().positive(),
  /** Short reason, shown to the buyer, e.g. "Paid A$30 directly by bank transfer". */
  reason: z.string().trim().min(1).max(500),
  /** Email the buyer. Defaults to true. */
  notify_customer: z.boolean().optional().default(true),
  /** Optional longer note shown to the buyer in the email. */
  note: z.string().trim().max(2000).optional(),
  /**
   * Change nothing; return the amounts, the schedule change and the rendered
   * email. Named `preview` (not dry_run) because the MCP dispatcher intercepts
   * dry_run and never calls the route.
   */
  preview: z.boolean().optional(),
  /** Must be true to apply: the credit moves the order total and emails the buyer. */
  confirm: z.boolean().optional(),
})

export type ApplyOrderCreditBody = z.infer<typeof applyOrderCreditSchema>
