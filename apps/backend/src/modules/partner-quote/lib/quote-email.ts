/**
 * The quote email's payload (#1420).
 *
 * PURE, and separate from the workflow that sends it, because every one of
 * these fields is a claim made to a buyer about a commercial commitment and
 * each has a wrong answer that reads perfectly well:
 *
 * - a landed total of `0` where the quote could not price one,
 * - an expiry this email computed rather than the one the price list enforces,
 * - a greeting addressed to nobody.
 *
 * A pure builder is the only way those get asserted without standing up a
 * notification provider.
 */

import { quoteAmountDue, type QuoteAmountDue } from "./quote-amount-due"

/** What the template's `variables` block declares. Nothing more, nothing less. */
export type QuoteEmailData = {
  recipient_name: string
  partner_name: string
  quote_url: string
  landed_total: string
  destination: string
  line_count: number
  /**
   * The number of PIECES quoted, summed across every line (#1538 follow-up).
   *
   * 🔴 Added because `line_count` was being rendered as one. Both quote emails
   * said "your quote for {{line_count}} item(s)", and `line_count` is
   * `lines.length` — so a single line of 29 scarves announced itself as "1
   * item(s)", and Marcha's six-line quote of ten pieces as "6". The number was
   * right for a question nobody asked and wrong for the one the buyer reads.
   *
   * Both are kept. A buyer wants the pieces; the line count still says how the
   * basket is broken up, and templates already reference it.
   */
  total_quantity: number
  expires_on: string
  /** The quote's price covers delivery. False = freight is a line of its own on the quote. */
  delivery_included: boolean
  /** The deposit as money, and as a share. Null when the quote names none or its tax is not known. */
  amount_to_pay_now: string | null
  deposit_pct: number | null
  current_year: number
}

/**
 * PURE: how many pieces this quote is for.
 *
 * 🔑 Non-numeric and negative quantities are SKIPPED rather than coerced. A
 * `Number(undefined)` is `NaN`, and one bad line would otherwise turn the whole
 * count into "NaN item(s)" in a buyer's inbox — a wrong number that at least
 * announces itself, unlike the one this replaces, but still not something to
 * send. A line we cannot read contributes nothing and the rest still counts.
 */
export function totalQuotedQuantity(
  lines: Array<{ quantity?: unknown }> | null | undefined
): number {
  let total = 0
  for (const line of lines ?? []) {
    const quantity = Number(line?.quantity)
    if (!Number.isFinite(quantity) || quantity <= 0) continue
    total += quantity
  }
  return total
}

/**
 * A currency amount as a buyer should read it.
 *
 * Fixed `en-US` rather than the ambient locale: this runs on a server whose
 * locale is an accident of its container, and a quote that formats differently
 * depending on which task rendered it is not evidence of anything.
 */
export function formatQuoteMoney(
  amount: number | null | undefined,
  currencyCode: string | null | undefined
): string | null {
  if (amount === null || amount === undefined) return null
  const value = Number(amount)
  if (!Number.isFinite(value)) return null

  const currency = String(currencyCode ?? "").trim().toUpperCase()
  if (!currency) return null

  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(
      value
    )
  } catch {
    // An unknown ISO code must not cost the buyer their link.
    return `${value} ${currency}`
  }
}

/** "Berlin, Germany" · "Germany" · "DE" — the most specific thing we can say. */
export function formatQuoteDestination(input: {
  city?: string | null
  countryCode?: string | null
}): string {
  const city = String(input.city ?? "").trim()
  const code = String(input.countryCode ?? "").trim().toUpperCase()

  let country = code
  if (code.length === 2) {
    try {
      country =
        new Intl.DisplayNames(["en"], { type: "region" }).of(code) || code
    } catch {
      country = code
    }
  }

  if (city && country) return `${city}, ${country}`
  return city || country || "your destination"
}

type FrozenMoney = {
  quoted_landed_total?: unknown
  quoted_tax_total?: unknown
  quoted_tax_inclusive?: boolean | null
  quoted_duty_total?: unknown
  quoted_import_tax_total?: unknown
  quoted_ddp_fee_total?: unknown
}

/**
 * PURE: the whole price as frozen, with tax and prepaid duty: the total on the
 * quote page. Null when the tax could not be worked out.
 */
export function quoteTotalWithTax(q: FrozenMoney): number | null {
  if (q.quoted_landed_total == null || q.quoted_tax_total == null || q.quoted_tax_inclusive == null) return null
  const parts = [
    q.quoted_landed_total,
    q.quoted_tax_inclusive ? 0 : q.quoted_tax_total,
    q.quoted_duty_total ?? 0,
    q.quoted_import_tax_total ?? 0,
    q.quoted_ddp_fee_total ?? 0,
  ]
  const total = Math.round(parts.reduce<number>((n, x) => n + Number(x), 0) * 100) / 100
  return total > 0 ? total : null
}

/**
 * PURE: what the buyer pays when they accept, or null when we cannot say. The
 * same function as the quote page and acceptance, so 30% when no deposit is named.
 */
export function quoteAmountToPayNow(q: FrozenMoney & { deposit_pct?: number | null }, already_paid = 0): QuoteAmountDue | null {
  const total = quoteTotalWithTax(q)
  if (total === null) return null
  const due = quoteAmountDue({ total, already_paid, deposit_pct: q.deposit_pct })
  return due.deposit_amount > 0 ? due : null
}

/** The expiry the quote was minted with, never one recomputed here. */
export function formatQuoteExpiry(expiresAt: Date | string | null | undefined): string | null {
  if (!expiresAt) return null
  const date = new Date(expiresAt as any)
  if (Number.isNaN(date.getTime())) return null

  try {
    return new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }).format(date)
  } catch {
    return date.toISOString().slice(0, 10)
  }
}

/**
 * PURE: everything the template needs, from the row that was just frozen.
 *
 * 🔴 `landed_total` falls back to a phrase, never to a number. `Number(null)`
 * is `0` and `0` formats as a perfectly convincing "₹0.00" — this system has
 * already shipped bulk orders free once from a zero nobody questioned
 * (#1430). An unpriced quote must say it has no total here, and let the page
 * be the place the buyer finds out why.
 */
export function buildQuoteEmailData(input: {
  quote: {
    recipient_name?: string | null
    recipient_company?: string | null
    currency_code?: string | null
    destination_city?: string | null
    destination_country_code?: string | null
    expires_at?: Date | string | null
    delivery_included?: boolean | null
    deposit_pct?: number | null
  } & FrozenMoney
  /** A deposit the buyer paid with the request (#2984). It comes off first. */
  alreadyPaid?: number
  partnerName?: string | null
  quoteUrl: string
  lineCount: number
  /** Pieces across every line — see `total_quantity` on the payload type. */
  totalQuantity: number
  now: Date
}): QuoteEmailData {
  const q = input.quote
  const payNow = quoteAmountToPayNow(q, input.alreadyPaid)

  return {
    // A company is a worse greeting than a person and a better one than
    // "Hi ,". Never an empty string: the salutation is the first line.
    recipient_name:
      String(q.recipient_name ?? "").trim() ||
      String(q.recipient_company ?? "").trim() ||
      "there",
    partner_name: String(input.partnerName ?? "").trim() || "Jaal Yantra Textiles",
    quote_url: input.quoteUrl,
    landed_total:
      formatQuoteMoney(quoteTotalWithTax(q) ?? (q.quoted_landed_total as number | null) ?? null, q.currency_code ?? null) ??
      "Shown on your quote",
    destination: formatQuoteDestination({
      city: q.destination_city ?? null,
      countryCode: q.destination_country_code ?? null,
    }),
    line_count: input.lineCount,
    total_quantity: input.totalQuantity,
    expires_on: formatQuoteExpiry(q.expires_at ?? null) ?? "the date shown on your quote",
    delivery_included: q.delivery_included === true,
    amount_to_pay_now: formatQuoteMoney(payNow?.deposit_amount, q.currency_code ?? null),
    deposit_pct: payNow?.deposit_pct ?? null,
    current_year: input.now.getUTCFullYear(),
  }
}
