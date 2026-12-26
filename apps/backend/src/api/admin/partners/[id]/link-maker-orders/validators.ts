import { z } from "@medusajs/framework/zod"

/**
 * #3062 — what JYT staff can do on a maker order, in the maker's place or as
 * JYT. One flat body (so the assistant tool's field list can be checked
 * against it); what each action needs is enforced below, and a field that
 * belongs to another action is refused rather than ignored.
 */
const NEEDS: Record<string, { required: string[]; optional: string[] }> = {
  accept: { required: [], optional: [] },
  decline: { required: ["reason"], optional: [] },
  book_label: { required: ["carrier", "weight_grams"], optional: ["dimensions_cm"] },
  cancel_label: { required: [], optional: ["reason"] },
  record_return: { required: ["kind"], optional: ["reason"] },
  settle_return: { required: ["return_courier"], optional: ["refund_maker_pay", "note"] },
  adjust_courier: { required: ["amount", "note"], optional: [] },
}

export const AdminMakerOrderActionSchema = z
  .object({
    action: z.enum(["accept", "decline", "book_label", "cancel_label", "record_return", "settle_return", "adjust_courier"]),
    /** adjust_courier: rupees the courier billed over (+) or under (-) what was charged. Never 0. */
    amount: z.number().min(-100_000).max(100_000).refine((n) => n !== 0, "The difference cannot be 0").optional(),
    reason: z.string().trim().min(3).max(500).nullish(),
    carrier: z.string().trim().min(1).max(40).optional(),
    weight_grams: z.number().int().positive().max(100_000).optional(),
    dimensions_cm: z
      .object({ length: z.number().positive(), width: z.number().positive(), height: z.number().positive() })
      .strict()
      .optional(),
    kind: z.enum(["rto", "buyer_return"]).optional(),
    /** What bringing the parcel back cost, in rupees. 0 when nothing is to be charged. */
    return_courier: z.number().nonnegative().max(100_000).optional(),
    /** Give the maker's pay back to the seller (only when JYT pays this maker and has not paid it out). */
    refund_maker_pay: z.boolean().optional(),
    note: z.string().trim().max(500).nullish(),
  })
  .strict()
  .superRefine((body, ctx) => {
    const needs = NEEDS[body.action]
    for (const key of needs.required) {
      if ((body as any)[key] == null) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: `${body.action} needs ${key}` })
      }
    }
    const allowed = new Set(["action", ...needs.required, ...needs.optional])
    for (const key of Object.keys(body)) {
      if (!allowed.has(key) && (body as any)[key] != null) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: `${key} does not belong to ${body.action}` })
      }
    }
  })
export type AdminMakerOrderActionBody = z.infer<typeof AdminMakerOrderActionSchema>
