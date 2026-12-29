import { z } from "@medusajs/framework/zod"

import { PriceAskShape } from "../quotes/[token]/price-ask/validators"

/**
 * What a buyer may send from a shop (#2984). Strict, so a price, an amount or
 * a partner id in the body is refused rather than ignored.
 */

/** One line of text: a name can never carry a line break into an email. */
const line = (max: number) =>
  z
    .string()
    .transform((s) => s.replace(/[\u0000-\u001f\u007f]+/g, " ").trim())
    .pipe(z.string().max(max))
const required = (max: number, message: string) => line(max).pipe(z.string().min(1, message))
const optional = (max: number) =>
  line(max)
    .nullish()
    .transform((s) => s || null)
const text = (max: number) =>
  z
    .string()
    // Keep line breaks, drop the other control characters.
    .transform((s) => s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").trim())
    .pipe(z.string().max(max))
    .nullish()
    .transform((s) => s || null)
const country = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z]{2}$/, "Use a two-letter country code")

const requestLines = z
  .array(
    z
      .object({
        variant_id: z.string().min(1).max(100),
        quantity: z.number().int().min(1).max(100000),
        note: text(500),
        color: optional(120),
        choices: z.record(z.string().max(100), z.string().max(200)).nullish(),
      })
      .strict()
  )
  .max(30, "Up to 30 pieces in one request")

/** What would the deposit on these pieces be? */
export const StoreBuyingRequestDeposit = z.object({ lines: requestLines, country_code: country }).strict()
export type StoreBuyingRequestDepositType = z.infer<typeof StoreBuyingRequestDeposit>

export const StoreCreateBuyingRequest = z
  .object({
    lines: requestLines,
    message: text(5000),
    name: required(200, "Your name is needed"),
    email: z.string().trim().toLowerCase().email().max(320),
    phone: required(40, "Your phone number is needed"),
    company: optional(200),
    tax_id: optional(60),
    address: z
      .object({
        address_1: required(300, "Your address is needed"),
        address_2: optional(300),
        city: required(120, "Your city is needed"),
        province: optional(120),
        postal_code: optional(20),
        country_code: country,
      })
      .strict(),
    /** The shop country the buyer is in: decides the deposit's currency. */
    country_code: country,
    wants_jyt_help: z.boolean().optional(),
    /** "Price you have in mind", in the deposit's currency. JYT only: it never reaches the shop. */
    price_in_mind: PriceAskShape.nullish(),
    /**
     * The deposit the page showed. Only compared with ours, never charged: if
     * they differ the buyer sees the new amount and sends again.
     */
    shown_deposit: z.number().positive().max(1_000_000_000).optional(),
    /** The token of an earlier, unpaid try this one replaces. */
    replaces: z.string().max(200).nullish(),
  })
  .strict()
export type StoreCreateBuyingRequestType = z.infer<typeof StoreCreateBuyingRequest>

export const StoreBuyingRequestFile = z
  .object({
    name: z.string().min(1).max(300),
    type: z.string().min(1).max(100),
    content_base64: z.string().min(1),
  })
  .strict()
export type StoreBuyingRequestFileType = z.infer<typeof StoreBuyingRequestFile>
