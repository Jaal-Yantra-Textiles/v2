import { z } from "@medusajs/framework/zod"

/** The price a buyer would like to pay, for one piece or for everything (#2984). */
export const PriceAskShape = z
  .object({
    amount: z.number().positive().max(1_000_000_000),
    basis: z.enum(["piece", "total"]),
    note: z
      .string()
      // Keep line breaks, drop the other control characters.
      .transform((s) => s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").trim())
      .pipe(z.string().max(1000))
      .nullish()
      .transform((s) => s || null),
  })
  .strict()
export type PriceAskType = z.infer<typeof PriceAskShape>
