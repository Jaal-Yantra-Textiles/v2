import { z } from "@medusajs/framework/zod"

import type {
  MintPartnerQuotePayload,
  QuoteReadinessPayload,
} from "../../../../../hooks/api/partner-quotes"
import {
  QuoteBuyerShape,
  buyerEmailRefinement,
  dutyUndertakingRefinement,
  gridNumber,
} from "../quote-create-form/schema"

/**
 * Pure logic behind the one-page quote on a buying request (#2856).
 *
 * Kept out of the component so the rules that decide money — which lines are
 * sent, which freight, whether import costs apply — are tested without React.
 */

/** One line of the basket: a variant from the partner's own store. */
export const EnquiryQuoteLineSchema = z.object({
  product_id: z.string(),
  variant_id: z.string(),
  quantity: gridNumber,
  /**
   * Unit price for THIS quote only, in the STORE's default currency — the same
   * `override_unit_amount` the wizard's grid sends (#1446). Blank = rate on file.
   */
  override: gridNumber,
  /**
   * Weight of one piece in grams, typed here because the catalogue has none.
   * Used only for the courier price; precedence on the server is
   * manual > variant > product.
   */
  unit_weight_grams: gridNumber,
})

export type EnquiryQuoteLine = z.infer<typeof EnquiryQuoteLineSchema>

/**
 * One optional extra the producer can tick when they accept ("Her own colour"
 * +500 a colour). Loose at form level — a half-typed row is reported by
 * `extrasNeeded`, and empty rows are dropped by `buildExtrasPayload`.
 */
export const EnquiryQuoteExtraSchema = z.object({
  label: z.string(),
  /** In the QUOTE currency. */
  amount: gridNumber,
  per: z.enum(["order", "piece", "each"]),
  /** What one is called when `per` is "each" ("colour"). */
  each_label: z.string().optional(),
})

export type EnquiryQuoteExtra = z.infer<typeof EnquiryQuoteExtraSchema>

export const MAX_QUOTE_EXTRAS = 10

export const EnquiryQuoteSchema = QuoteBuyerShape.extend({
  lines: z.array(EnquiryQuoteLineSchema),
  /** "Ready in N days", appended to the note on submit. */
  ready_in_days: gridNumber,
  /** Worked out by the courier, or typed by hand. */
  freight_mode: z.enum(["auto", "hand"]),
  /** Extras the buyer can pick at accept. Never prefilled. */
  extras: z.array(EnquiryQuoteExtraSchema).max(MAX_QUOTE_EXTRAS).optional(),
}).superRefine((value, ctx) => {
  buyerEmailRefinement(value, ctx)
  dutyUndertakingRefinement(value, ctx)
})

export type EnquiryQuoteValues = z.infer<typeof EnquiryQuoteSchema>

/**
 * Whether the quote crosses a border.
 *
 * 🔴 A known origin decides it outright. An UNKNOWN origin is not "domestic"
 * (see quote-create.tsx) — except for the founder's rule: an India destination
 * quoted in rupees is an India-to-India sale, because every store that quotes
 * INR to India dispatches from India today.
 */
export const isDomesticLane = (
  originCountryCode: string | null | undefined,
  destinationCountryCode: string | null | undefined,
  currencyCode: string | null | undefined
): boolean => {
  const origin = String(originCountryCode ?? "").trim().toUpperCase()
  const destination = String(destinationCountryCode ?? "").trim().toUpperCase()
  if (!destination) {
    return false
  }
  if (origin) {
    return origin === destination
  }
  return (
    destination === "IN" &&
    String(currencyCode ?? "").trim().toLowerCase() === "inr"
  )
}

const positive = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v > 0

/** The note with "Ready in N days." appended; blank days leave it alone. */
export const appendReadyIn = (
  note: string | null | undefined,
  days: number | null | undefined
): string => {
  const base = String(note ?? "").trim()
  if (!positive(days)) {
    return base
  }
  const n = Math.round(days)
  const sentence = `Ready in ${n} ${n === 1 ? "day" : "days"}.`
  return base ? `${base}\n\n${sentence}` : sentence
}

/** What the catalogue already knows about a variant's weight, or null. */
export const catalogueWeight = (
  variant: { weight?: number | null } | null | undefined,
  product: { weight?: number | null } | null | undefined
): number | null => {
  const v = variant?.weight
  if (positive(v)) return v
  const p = product?.weight
  if (positive(p)) return p
  return null
}

type MintLine = MintPartnerQuotePayload["lines"][number]

/**
 * The lines both calls send.
 *
 * 🔴 A blank or zero quantity is "not in this basket" — dropped, never sent as
 * a zero (a zero would mint an ACTIVE price of zero). A blank price is "rate on
 * file", never a zero. The same variant twice is merged, because the backend
 * keys a quote's price list by variant.
 */
export const buildQuoteLines = (lines: EnquiryQuoteLine[]): MintLine[] => {
  const out: MintLine[] = []
  for (const line of lines ?? []) {
    if (!line?.variant_id || !positive(line.quantity)) {
      continue
    }
    const existing = out.find((l) => l.variant_id === line.variant_id)
    if (existing) {
      existing.quantity += Math.round(line.quantity)
      continue
    }
    out.push({
      variant_id: line.variant_id,
      quantity: Math.round(line.quantity),
      position: out.length,
      ...(positive(line.override)
        ? { override_unit_amount: line.override }
        : {}),
      ...(positive(line.unit_weight_grams)
        ? { unit_weight_grams: Math.round(line.unit_weight_grams) }
        : {}),
    })
  }
  return out
}

/** Freight typed by hand is sent ONLY in hand mode; switching back drops it. */
const handFreight = (values: EnquiryQuoteValues) =>
  values.freight_mode === "hand" && positive(values.freight_override_amount)
    ? values.freight_override_amount
    : null

export const buildReadinessPayload = (
  values: EnquiryQuoteValues
): QuoteReadinessPayload => ({
  lines: buildQuoteLines(values.lines).map((l) => ({
    variant_id: l.variant_id,
    quantity: l.quantity,
    ...(l.unit_weight_grams ? { unit_weight_grams: l.unit_weight_grams } : {}),
    // 🔴 The typed price must reach the check too: a piece with no price on
    // file is priced by it, and without it the check refuses the line.
    ...(l.override_unit_amount ? { override_unit_amount: l.override_unit_amount } : {}),
  })),
  destination_country_code: values.destination_country_code,
  destination_postal_code: values.destination_postal_code?.trim() || null,
  destination_city: values.destination_city?.trim() || null,
  currency_code: values.currency_code,
  freight_override_amount: handFreight(values),
})

type MintExtra = NonNullable<MintPartnerQuotePayload["extras"]>[number]

const isBlankExtra = (x: EnquiryQuoteExtra | null | undefined) =>
  !x ||
  (!String(x.label ?? "").trim() &&
    !(typeof x.amount === "number" && Number.isFinite(x.amount)) &&
    !String(x.each_label ?? "").trim())

/**
 * The extras the mint sends. Fully blank rows are dropped; `each_label` goes
 * only with `per: "each"`. Half-typed rows are blocked earlier by
 * `extrasNeeded`, so anything reaching here incomplete is dropped rather than
 * sent as a guaranteed 400.
 */
export const buildExtrasPayload = (
  extras: EnquiryQuoteExtra[] | null | undefined
): MintExtra[] => {
  const out: MintExtra[] = []
  for (const x of extras ?? []) {
    if (isBlankExtra(x)) continue
    const label = String(x.label ?? "").trim()
    const eachLabel = String(x.each_label ?? "").trim()
    if (!label || !positive(x.amount)) continue
    if (x.per === "each" && !eachLabel) continue
    out.push({
      label,
      amount: x.amount,
      per: x.per,
      ...(x.per === "each" ? { each_label: eachLabel } : {}),
    })
  }
  return out.slice(0, MAX_QUOTE_EXTRAS)
}

export type ExtraMissing = { code: "extra"; index: number; label: string }

/** Started-but-incomplete extra rows: a label with no price, or "each" with no name. */
export const extrasNeeded = (
  extras: EnquiryQuoteExtra[] | null | undefined
): ExtraMissing[] => {
  const out: ExtraMissing[] = []
  ;(extras ?? []).forEach((x, index) => {
    if (isBlankExtra(x)) return
    const label = String(x.label ?? "").trim()
    if (
      !label ||
      !positive(x.amount) ||
      (x.per === "each" && !String(x.each_label ?? "").trim())
    ) {
      out.push({ code: "extra", index, label })
    }
  })
  return out
}

/** "a colour" / "for the whole order" / "a piece" — how the price reads. */
export const extraPerPhrase = (x: {
  per: "order" | "piece" | "each"
  each_label?: string | null
}): string => {
  if (x.per === "order") return "for the whole order"
  if (x.per === "piece") return "a piece"
  const unit = String(x.each_label ?? "").trim()
  return unit ? `a ${unit}` : "each"
}

export const buildMintPayload = (
  values: EnquiryQuoteValues,
  options: { domestic: boolean }
): MintPartnerQuotePayload => {
  const freight = handFreight(values)
  // Import costs exist only on an export; on a domestic lane the section is
  // hidden, so anything left in it from an earlier destination is dropped.
  const prepaid = !options.domestic && Boolean(values.duties_prepaid)
  const note = appendReadyIn(values.partner_note, values.ready_in_days)

  return {
    // Blank = the producer's own email, filled by the backend (#2856).
    ...(values.buyer_email?.trim()
      ? { buyer_email: values.buyer_email.trim() }
      : {}),
    ...(values.enquiry_id ? { enquiry_id: values.enquiry_id } : {}),
    recipient_name: values.recipient_name || null,
    recipient_company: values.recipient_company || null,
    buyer_tax_id: options.domestic ? null : values.buyer_tax_id?.trim() || null,
    buyer_tax_id_type: options.domestic
      ? null
      : values.buyer_tax_id_type?.trim() || null,
    partner_note: note || null,
    lines: buildQuoteLines(values.lines),
    destination_country_code: values.destination_country_code,
    destination_postal_code: values.destination_postal_code?.trim() || null,
    destination_city: values.destination_city?.trim() || null,
    currency_code: values.currency_code,
    ttl_days: values.ttl_days,
    // 🔑 `?? null`, never `|| null`: a 0% deposit is a real term.
    deposit_pct: values.deposit_pct ?? null,
    balance_trigger: values.balance_trigger ?? null,
    // An amount and where it came from travel together, or not at all.
    freight_override_amount: freight,
    freight_basis: freight !== null ? values.freight_basis?.trim() || null : null,
    // Optional extras the producer can tick at accept. Mint only — the
    // readiness check prices no extras.
    ...(() => {
      const extras = buildExtrasPayload(values.extras)
      return extras.length ? { extras } : {}
    })(),
    // The DDP rates are sent only with the promise (#1447).
    duties_prepaid: prepaid,
    ...(prepaid
      ? {
          duty_rate_percent: values.duty_rate_percent ?? null,
          import_tax_rate_percent: values.import_tax_rate_percent ?? null,
          ddp_fee_total: values.ddp_fee_total ?? null,
          duty_basis: values.duty_basis || null,
        }
      : {}),
  }
}

const BALANCE_PHRASE: Record<string, string> = {
  dispatch: "balance when the goods ship",
  sample_approved: "balance when the buyer approves a sample",
  manual: "balance when you ask for it",
}

/**
 * "30% deposit · balance when the goods ship · quote valid 14 days".
 *
 * A blank deposit reads as 30% because that is what the backend applies when
 * none is named; a 0 reads as "no deposit", because it means exactly that.
 */
export const termsSummary = (terms: {
  deposit_pct?: number | null
  balance_trigger?: string | null
  ttl_days?: number | null
}): string => {
  const deposit = terms.deposit_pct ?? 30
  const depositPart = deposit === 0 ? "no deposit" : `${deposit}% deposit`
  const balancePart =
    deposit >= 100
      ? null
      : BALANCE_PHRASE[terms.balance_trigger ?? "dispatch"] ??
        BALANCE_PHRASE.dispatch
  const ttl = terms.ttl_days ?? 14
  const ttlPart = `quote valid ${ttl} ${ttl === 1 ? "day" : "days"}`
  return [depositPart, balancePart, ttlPart].filter(Boolean).join(" · ")
}

const STOP_WORDS = new Set([
  "with",
  "from",
  "that",
  "this",
  "pieces",
  "piece",
  "ready",
  "style",
  "made",
  "order",
])

const words = (s: string | null | undefined) =>
  new Set(
    String(s ?? "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4 && !STOP_WORDS.has(w))
      .map((w) => (w.endsWith("s") ? w.slice(0, -1) : w))
  )

/**
 * The one store product whose title shares the most words with the request
 * title — or null when there is no overlap or the best score is a tie. A guess
 * the partner did not make is only worth making when it is unambiguous.
 */
export const matchProductByTitle = <
  P extends { id: string; title?: string | null },
>(
  requestTitle: string | null | undefined,
  products: P[]
): P | null => {
  const wanted = words(requestTitle)
  if (!wanted.size) return null
  let best: P | null = null
  let bestScore = 0
  let tie = false
  for (const p of products ?? []) {
    let score = 0
    for (const w of words(p.title)) {
      if (wanted.has(w)) score++
    }
    if (score > bestScore) {
      best = p
      bestScore = score
      tie = false
    } else if (score > 0 && score === bestScore) {
      tie = true
    }
  }
  return bestScore > 0 && !tie ? best : null
}

export type MissingItem =
  | { code: "product" }
  | { code: "quantity" }
  | { code: "weight"; title: string }
  | { code: "price"; title: string }
  | { code: "destination" }
  | { code: "freight" }

/**
 * What still stops the quote from being sent, in the order the page asks.
 * `weightKnown(variantId)` says whether the catalogue already has a weight.
 */
export const stillNeeded = (
  values: Pick<
    EnquiryQuoteValues,
    | "lines"
    | "destination_country_code"
    | "destination_postal_code"
    | "destination_city"
    | "freight_mode"
    | "freight_override_amount"
  >,
  lineInfo: (variantId: string) => {
    weightKnown: boolean
    /** False when the piece has no price on file (a draft from photos). */
    priceKnown?: boolean
    title: string
  }
): MissingItem[] => {
  const missing: MissingItem[] = []
  const picked = (values.lines ?? []).filter((l) => l.variant_id)
  if (!picked.length) {
    missing.push({ code: "product" })
  } else if (!picked.some((l) => positive(l.quantity))) {
    missing.push({ code: "quantity" })
  }
  for (const line of picked) {
    if (!positive(line.quantity)) continue
    const info = lineInfo(line.variant_id)
    if (info.priceKnown === false && !positive(line.override)) {
      missing.push({ code: "price", title: info.title })
    }
    if (!info.weightKnown && !positive(line.unit_weight_grams)) {
      missing.push({ code: "weight", title: info.title })
    }
  }
  if (!isDestinationComplete(values)) {
    missing.push({ code: "destination" })
  }
  if (values.freight_mode === "hand" && !positive(values.freight_override_amount)) {
    missing.push({ code: "freight" })
  }
  return missing
}

/** A country, and a postcode or city to rate against. */
export const isDestinationComplete = (values: {
  destination_country_code?: string | null
  destination_postal_code?: string | null
  destination_city?: string | null
}) =>
  String(values.destination_country_code ?? "").trim().length === 2 &&
  Boolean(
    values.destination_postal_code?.trim() || values.destination_city?.trim()
  )
