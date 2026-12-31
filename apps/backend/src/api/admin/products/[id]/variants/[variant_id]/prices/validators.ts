import { z } from "@medusajs/framework/zod"

export const SetVariantPricesSchema = z.strictObject({
  prices: z
    .array(
      z.strictObject({
        // A zero price sells the piece for nothing.
        amount: z.number().positive().max(1_000_000_000),
        currency_code: z.string().trim().regex(/^[A-Za-z]{3}$/, "Use a 3-letter currency code, e.g. 'inr'."),
      })
    )
    .min(1)
    .max(50),
  preview: z.boolean().optional(),
})
export type SetVariantPricesReq = z.infer<typeof SetVariantPricesSchema>
