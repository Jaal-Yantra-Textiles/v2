import { z } from "@medusajs/framework/zod"
import { MedusaError } from "@medusajs/framework/utils"

/**
 * Optional extras on a partner quote.
 *
 * A supplier answering a buying request can offer things the buyer may add —
 * "her own colour" +500 a colour, "fibre certificate" +500 for the order,
 * "GI tag for the embroidery" +500 a stole. They are OFFERED at mint and
 * PICKED at accept; only the picked ones become cart lines.
 *
 * 🔑 Extras never move `quoted_subtotal` / `quoted_landed_total`. They are
 * optional, so the frozen basket totals describe the quote WITHOUT them, and
 * `assertCartMatchesQuoteStep` checks the cart before any extra is added.
 *
 * Stored on `partner_quote.extras` (json) as `QuoteExtrasState`:
 *   { offered: QuoteExtra[], accepted: AcceptedQuoteExtra[] | null }
 * `accepted` is null until the quote is accepted, then the list of what was
 * actually added to the cart (possibly empty).
 *
 * Amounts are in the QUOTE currency, and are taxed like the quote's own lines:
 * the cart line copies `is_tax_inclusive` from the quote's variant lines (see
 * `add-quote-extras` in accept-quote.ts).
 */

export const QUOTE_EXTRAS_MAX = 10
export const QUOTE_EXTRA_METADATA_KEY = "quote_extra_id"

export type QuoteExtraPer = "order" | "piece" | "each"

export type QuoteExtra = {
  /** Server-assigned, stable: `qx_1`, `qx_2`… in the order offered. */
  id: string
  label: string
  amount: number
  per: QuoteExtraPer
  /** What one unit is called when `per` is "each" ("colour"). Null otherwise. */
  each_label: string | null
  note: string | null
}

export type AcceptedQuoteExtra = {
  id: string
  label: string
  amount: number
  per: QuoteExtraPer
  each_label: string | null
  /** The buyer's count, only for `per: "each"`. */
  count: number | null
  /** Cart line quantity: 1 / pieces / count. */
  quantity: number
  total: number
}

export type QuoteExtrasState = {
  offered: QuoteExtra[]
  accepted: AcceptedQuoteExtra[] | null
}

export type QuoteExtraPick = { id: string; count?: number | null }

/** One offered extra, as the mint body sends it. */
export const QuoteExtraInput = z
  .object({
    /** Ignored: the server assigns ids by position. Accepted so a client can round-trip a list. */
    id: z.string().max(40).optional(),
    label: z.string().trim().min(1).max(120),
    amount: z.number().positive(),
    per: z.enum(["order", "piece", "each"]),
    each_label: z.string().trim().max(40).nullish(),
    note: z.string().max(300).nullish(),
  })
  .superRefine((x, ctx) => {
    if (x.per === "each" && !x.each_label) {
      ctx.addIssue({
        code: "custom",
        message:
          'An extra charged "each" needs each_label — what one of them is called (e.g. "colour").',
        path: ["each_label"],
      })
    }
  })

export const QuoteExtrasInput = z.array(QuoteExtraInput).max(QUOTE_EXTRAS_MAX)

export type QuoteExtraInputType = z.infer<typeof QuoteExtraInput>

/** The accept body's picks. */
export const QuoteExtraPicksInput = z
  .array(
    z.object({
      id: z.string().min(1).max(40),
      count: z.number().int().min(1).max(100000).nullish(),
    })
  )
  .max(QUOTE_EXTRAS_MAX)

const money = (n: number) => Math.round(n * 100) / 100

/**
 * Freeze the offered list for the quote row. Ids are assigned by position so
 * they are stable and never client-chosen. Returns null for no extras, so a
 * quote without extras stores exactly what it stored before.
 */
export function freezeQuoteExtras(
  input: ReadonlyArray<QuoteExtraInputType> | null | undefined
): QuoteExtrasState | null {
  if (!input?.length) return null
  const offered: QuoteExtra[] = input.map((x, i) => ({
    id: `qx_${i + 1}`,
    label: String(x.label).trim(),
    amount: money(Number(x.amount)),
    per: x.per,
    each_label: x.per === "each" ? String(x.each_label ?? "").trim() || null : null,
    note: x.note?.trim() ? x.note.trim() : null,
  }))
  return { offered, accepted: null }
}

/** Tolerant read of the json column. Anything malformed reads as "no extras". */
export function readQuoteExtras(raw: unknown): QuoteExtrasState {
  const obj = (raw && typeof raw === "object" ? raw : {}) as any
  const offered: QuoteExtra[] = Array.isArray(obj.offered)
    ? obj.offered
        .filter(
          (x: any) =>
            x &&
            typeof x.id === "string" &&
            typeof x.label === "string" &&
            Number(x.amount) > 0 &&
            ["order", "piece", "each"].includes(x.per)
        )
        .map((x: any) => ({
          id: x.id,
          label: x.label,
          amount: Number(x.amount),
          per: x.per,
          each_label: x.each_label ?? null,
          note: x.note ?? null,
        }))
    : []
  const accepted: AcceptedQuoteExtra[] | null = Array.isArray(obj.accepted)
    ? obj.accepted
    : null
  return { offered, accepted }
}

/**
 * Turn the buyer's picks into what will be charged.
 *
 * Quantity rule: `order` → 1; `piece` → total pieces in the basket being
 * bought (after any dial); `each` → the buyer's count (default 1).
 *
 * 🔴 An id that is not offered on THIS quote is refused, naming it — a pick
 * is a price, and a price nobody offered must not reach a cart.
 */
export function resolveQuoteExtraPicks(input: {
  extras: QuoteExtrasState
  picks: ReadonlyArray<QuoteExtraPick> | null | undefined
  pieces: number
}): AcceptedQuoteExtra[] {
  const picks = input.picks ?? []
  if (!picks.length) return []
  const byId = new Map(input.extras.offered.map((x) => [x.id, x]))
  const seen = new Set<string>()
  const out: AcceptedQuoteExtra[] = []
  for (const pick of picks) {
    const extra = byId.get(pick.id)
    if (!extra) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Extra ${pick.id} is not offered on this quote.`
      )
    }
    if (seen.has(pick.id)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Extra ${pick.id} was picked twice.`
      )
    }
    seen.add(pick.id)

    let quantity: number
    let count: number | null = null
    if (extra.per === "order") {
      quantity = 1
    } else if (extra.per === "piece") {
      quantity = Math.max(0, Math.floor(Number(input.pieces) || 0))
    } else {
      const c = pick.count === null || pick.count === undefined ? 1 : Number(pick.count)
      if (!Number.isInteger(c) || c < 1) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Extra ${pick.id} needs a whole count of at least 1, not ${pick.count}.`
        )
      }
      count = c
      quantity = c
    }
    if (quantity < 1) continue
    out.push({
      id: extra.id,
      label: extra.label,
      amount: extra.amount,
      per: extra.per,
      each_label: extra.each_label,
      count,
      quantity,
      total: money(extra.amount * quantity),
    })
  }
  return out
}

/** "Extra: Her own colour (2 colours)". */
export function quoteExtraLineTitle(x: AcceptedQuoteExtra): string {
  const base = `Extra: ${x.label}`
  if (x.per !== "each" || !x.count) return base
  const unit = x.each_label || "item"
  return `${base} (${x.count} ${x.count === 1 ? unit : `${unit}s`})`
}

/**
 * Cart line inputs for the picked extras, skipping any extra the cart already
 * carries (idempotent re-run). Variant-less, custom-priced, and never
 * requiring shipping (#1195 — a variant-less line that requires shipping
 * makes the cart uncompletable).
 */
export function buildQuoteExtraCartItems(input: {
  quote_id: string
  accepted: ReadonlyArray<AcceptedQuoteExtra>
  is_tax_inclusive: boolean
  existing_extra_ids?: Iterable<string>
}) {
  const existing = new Set(input.existing_extra_ids ?? [])
  return input.accepted
    .filter((x) => !existing.has(x.id))
    .map((x) => ({
      title: quoteExtraLineTitle(x),
      quantity: x.quantity,
      unit_price: x.amount,
      is_custom_price: true,
      is_tax_inclusive: input.is_tax_inclusive,
      requires_shipping: false,
      metadata: {
        [QUOTE_EXTRA_METADATA_KEY]: x.id,
        quote_id: input.quote_id,
      },
    }))
}

/** Sum of line quantities: what "a piece" multiplies by. */
export function basketPieces(lines: ReadonlyArray<{ quantity?: unknown }>): number {
  return (lines ?? []).reduce((s, l) => s + (Number(l?.quantity) || 0), 0)
}
