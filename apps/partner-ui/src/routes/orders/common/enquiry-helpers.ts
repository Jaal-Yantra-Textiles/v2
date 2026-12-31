import type {
  AcceptQuoteExtraPick,
  EnquiryQuote,
  EnquiryQuoteExtra,
  PartnerEnquiry,
} from "../../../hooks/api/partner-enquiries"

/**
 * #2856 — pure helpers for the producer-enquiry screens. Kept free of React so
 * they can be unit-tested.
 */

/**
 * Whether a quote still stands. The server's `status_effective` wins when it
 * is there; otherwise `status` + `expires_at`, with `<=` like the server.
 */
export const quoteEffectiveStatus = (
  quote: Pick<EnquiryQuote, "status" | "status_effective" | "expires_at">,
  now: number = Date.now()
): string => {
  if (quote.status_effective) return quote.status_effective
  if (quote.status !== "active") return quote.status
  return quote.expires_at && new Date(quote.expires_at).getTime() <= now
    ? "expired"
    : "active"
}

/**
 * A quote the PRODUCER can still press "Accept & pay" on. Never one addressed
 * to their customer: she accepts from her email, and the server refuses the
 * producer's accept on it.
 */
export const canAcceptQuote = (
  quote: EnquiryQuote,
  now: number = Date.now()
): boolean =>
  quote.addressed_to !== "customer" &&
  !quote.accepted_cart_id &&
  quoteEffectiveStatus(quote, now) === "active"

/**
 * Where a buying request's quotes go. The server's `quotes_go_to` wins; an
 * older backend without it falls back to "is there a customer email".
 */
export const enquiryQuotesGoTo = (
  enquiry: Pick<PartnerEnquiry, "quotes_go_to" | "for_customer_email">
): "producer" | "customer" =>
  enquiry.quotes_go_to ??
  (enquiry.for_customer_email?.trim() ? "customer" : "producer")

/**
 * The status line on a customer-addressed quote, as the producer sees it:
 * "Sent to Meera · opened" / "Accepted by Meera".
 */
export const customerQuoteStatusLine = (
  quote: Pick<EnquiryQuote, "sent_to_name" | "accepted_cart_id" | "viewed_at">
): string => {
  const who = quote.sent_to_name?.trim() || "your customer"
  if (quote.accepted_cart_id) return `Accepted by ${who}`
  return quote.viewed_at ? `Sent to ${who} · opened` : `Sent to ${who} · not opened yet`
}

export type BestQuote =
  | { kind: "none" }
  | { kind: "mixed_currencies" }
  | { kind: "best"; amount: number; currency_code: string; quote_id: string }

/**
 * The lowest landed total among the quotes that still stand.
 *
 * 🔑 Only compared within one currency. "Lowest" across INR and USD is a
 * number with no meaning, so mixed currencies say so instead of picking one.
 */
export const bestLandedQuote = (
  quotes: EnquiryQuote[] | undefined,
  now: number = Date.now()
): BestQuote => {
  const priced = (quotes ?? []).filter(
    (q) =>
      q.quoted_landed_total !== null &&
      q.quoted_landed_total !== undefined &&
      quoteEffectiveStatus(q, now) === "active"
  )
  if (!priced.length) return { kind: "none" }

  const currencies = new Set(priced.map((q) => q.currency_code.toLowerCase()))
  if (currencies.size > 1) return { kind: "mixed_currencies" }

  const best = priced.reduce((min, q) =>
    Number(q.quoted_landed_total) < Number(min.quoted_landed_total) ? q : min
  )
  return {
    kind: "best",
    amount: Number(best.quoted_landed_total),
    currency_code: best.currency_code,
    quote_id: best.id,
  }
}

/**
 * The supplier's own row. As a supplier the backend returns ONLY my row, so
 * this is the first one; the partner id is matched when given.
 */
export const mySupplierRow = (
  enquiry: Pick<PartnerEnquiry, "suppliers">,
  partnerId?: string | null
) => {
  const rows = enquiry.suppliers ?? []
  if (partnerId) {
    return rows.find((r) => r.supplier_partner_id === partnerId) ?? null
  }
  return rows[0] ?? null
}

/** The street, city and country a request ships to, on one line. */
export const enquiryShipTo = (
  enquiry: Pick<
    PartnerEnquiry,
    | "ship_to_address_1"
    | "ship_to_address_2"
    | "ship_to_city"
    | "ship_to_province"
    | "ship_to_postal_code"
    | "destination_country_code"
  >
): string =>
  [
    enquiry.ship_to_address_1,
    enquiry.ship_to_address_2,
    enquiry.ship_to_city,
    enquiry.ship_to_province,
    enquiry.ship_to_postal_code,
    enquiry.destination_country_code?.toUpperCase(),
  ]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(", ")

/**
 * The quote lines a shop's request already names, one per variant (a quote
 * prices a variant once, so the same piece asked for twice is added up).
 */
export const requestedQuoteLines = (
  enquiry: Pick<PartnerEnquiry, "lines">
): { product_id: string; variant_id: string; quantity: number }[] => {
  const byVariant = new Map<
    string,
    { product_id: string; variant_id: string; quantity: number }
  >()
  for (const line of enquiry.lines ?? []) {
    if (!line.product_id || !line.variant_id) continue
    const seen = byVariant.get(line.variant_id)
    if (seen) seen.quantity += line.quantity
    else {
      byVariant.set(line.variant_id, {
        product_id: line.product_id,
        variant_id: line.variant_id,
        quantity: line.quantity,
      })
    }
  }
  return [...byVariant.values()]
}

/** The path that opens the quote form for an enquiry. */
export const quoteCreatePathForEnquiry = (enquiryId: string) =>
  `/orders/quotes/create?enquiry_id=${encodeURIComponent(enquiryId)}`

/** "5 Pashminas · 5 pcs · to AU" — the one-line summary of the ask. */
export const enquirySummaryLine = (
  enquiry: Pick<PartnerEnquiry, "quantity" | "destination_country_code">
) =>
  [
    enquiry.quantity !== null && enquiry.quantity !== undefined
      ? `Qty ${enquiry.quantity}`
      : null,
    enquiry.destination_country_code
      ? `to ${enquiry.destination_country_code.toUpperCase()}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ")

/**
 * #2858 (founder, 2026-12-15): a quote shows its GST and the total the producer
 * actually pays. Inclusive prices already contain the GST, so it reads "incl."
 * and is never added again. No figure is invented when the quote never worked
 * tax out: it says the payment adds it.
 */
export const quoteGstLine = (
  quote: {
    tax?: { status: string; total: number | null; inclusive: boolean } | null
    gross_total?: number | null
  },
  money: (n: number | null | undefined) => string
): { label: string; value: string; total: string | null } => {
  const t = quote.tax
  const gross = quote.gross_total ?? null
  if (t?.status === "zero_rated_export") return { label: "GST", value: "None (export)", total: money(gross) }
  if (t?.status === "not_applicable") return { label: "GST", value: "Not applicable", total: money(gross) }
  if (t?.status === "calculated" && t.total !== null && gross !== null) {
    return t.inclusive
      ? { label: "GST (included)", value: money(t.total), total: money(gross) }
      : { label: "GST", value: `+ ${money(t.total)}`, total: money(gross) }
  }
  return { label: "GST", value: "Added when you pay", total: null }
}

/**
 * The producer's ticks on a quote's optional extras: extra id → count.
 * A ticked `order`/`piece` extra carries count 1 (ignored by the backend).
 */
export type ExtraTicks = Record<string, number>

/** Pieces in the quote — what a "per piece" extra multiplies by. */
export const quotePieces = (quote: Pick<EnquiryQuote, "lines">): number =>
  (quote.lines ?? []).reduce((s, l) => s + (Number(l.quantity) || 0), 0)

const wholeCount = (n: unknown) => {
  const v = Math.floor(Number(n))
  return Number.isFinite(v) && v >= 1 ? v : 1
}

/** What one ticked extra adds: amount × (1 | pieces | count). */
export const extraLineTotal = (
  extra: EnquiryQuoteExtra,
  count: number | undefined,
  pieces: number
): number => {
  const qty =
    extra.per === "order" ? 1 : extra.per === "piece" ? pieces : wholeCount(count)
  return Math.round(extra.amount * qty * 100) / 100
}

/** Total the ticked extras add, in the quote currency. Unknown ids add nothing. */
export const ticksTotal = (
  extras: EnquiryQuoteExtra[] | null | undefined,
  ticks: ExtraTicks,
  pieces: number
): number => {
  let total = 0
  for (const x of extras ?? []) {
    if (!(x.id in ticks)) continue
    total += extraLineTotal(x, ticks[x.id], pieces)
  }
  return Math.round(total * 100) / 100
}

/**
 * The accept body's `extras`: only ticked extras that the quote actually
 * offers, `count` only for `per: "each"`. Empty when nothing is ticked, so an
 * accept without extras sends exactly what it sent before.
 */
export const buildAcceptExtras = (
  extras: EnquiryQuoteExtra[] | null | undefined,
  ticks: ExtraTicks
): AcceptQuoteExtraPick[] =>
  (extras ?? [])
    .filter((x) => x.id in ticks)
    .map((x) =>
      x.per === "each" ? { id: x.id, count: wholeCount(ticks[x.id]) } : { id: x.id }
    )
