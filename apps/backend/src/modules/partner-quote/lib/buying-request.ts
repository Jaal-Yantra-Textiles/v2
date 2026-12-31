/**
 * A buying request sent from a partner's own shop (#2984): the PURE rules.
 *
 * A buyer picks pieces on the shop, pays a refundable deposit, and the
 * request goes to that shop's partner as an ordinary buying request. No
 * container here, so every money decision below can be tested on its own.
 */
import { quoteLineTitle } from "./enquiry"

/**
 * The deposit (founder, 2026-12-30): 5% of the listed price of the pieces,
 * never under ₹200 or over ₹5,000. Settings: `B2B_DEPOSIT_PERCENT`,
 * `B2B_DEPOSIT_MIN_INR`, `B2B_DEPOSIT_MAX_INR`. Abroad the two limits are
 * converted at today's rate; the percentage needs no rate.
 */
export type DepositRules = { percent: number; min_inr: number; max_inr: number }
export const DEFAULT_DEPOSIT_RULES: DepositRules = { percent: 5, min_inr: 200, max_inr: 5000 }

export function depositRules(env: Record<string, string | undefined> = process.env): DepositRules {
  const read = (key: string, fallback: number, ok: (n: number) => boolean) => {
    const n = Number(env[key])
    return env[key]?.trim() && Number.isFinite(n) && ok(n) ? n : fallback
  }
  const d = DEFAULT_DEPOSIT_RULES
  const percent = read("B2B_DEPOSIT_PERCENT", d.percent, (n) => n > 0 && n <= 50)
  const min_inr = read("B2B_DEPOSIT_MIN_INR", d.min_inr, (n) => n >= 1 && n <= 100_000)
  const max_inr = read("B2B_DEPOSIT_MAX_INR", d.max_inr, (n) => n >= 1 && n <= 1_000_000)
  // Limits the wrong way round mean a typing mistake: use both defaults.
  return min_inr <= max_inr ? { percent, min_inr, max_inr } : { ...d, percent }
}

export const DEFAULT_REFUND_DAYS = 7

/**
 * Days without a quote before the deposit goes back by itself (founder,
 * 2026-12-30: 7). One setting: `B2B_DEPOSIT_REFUND_DAYS`.
 */
export function depositRefundDays(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.B2B_DEPOSIT_REFUND_DAYS)
  return Number.isInteger(n) && n >= 1 && n <= 90 ? n : DEFAULT_REFUND_DAYS
}

export function refundDueAt(paidAt: Date, days: number): Date {
  return new Date(paidAt.getTime() + days * 24 * 60 * 60 * 1000)
}

const digitsOf = (currencyCode: string): number => {
  try {
    return Math.min(
      new Intl.NumberFormat("en", { style: "currency", currency: currencyCode.toUpperCase() })
        .resolvedOptions().maximumFractionDigits ?? 2,
      2
    )
  } catch {
    // Not a code Intl knows: two decimals, like every other price here.
    return 2
  }
}

/** How the amount was reached, for the one line under it. */
export type DepositBasis = "percent" | "minimum" | "maximum" | "no_price"

/**
 * The deposit for pieces listed at `listedTotal` (in `currencyCode`; null when
 * none of them has a listed price), rounded to what the currency can be
 * charged in. `rate` is one rupee in that currency.
 */
export function depositAmount(
  rate: number,
  currencyCode: string,
  listedTotal: number | null = null,
  rules: DepositRules = DEFAULT_DEPOSIT_RULES
): { amount: number; basis: DepositBasis } {
  if (!Number.isFinite(rate) || rate <= 0) throw new Error("No exchange rate for the deposit")
  const f = 10 ** digitsOf(currencyCode)
  const round = (n: number) => Math.round(n * f) / f
  const min = round(rules.min_inr * rate)
  const max = round(rules.max_inr * rate)
  if (listedTotal === null || !Number.isFinite(listedTotal) || listedTotal <= 0) return { amount: min, basis: "no_price" }
  const share = round((listedTotal * rules.percent) / 100)
  if (share <= min) return { amount: min, basis: share === min ? "percent" : "minimum" }
  if (share >= max) return { amount: max, basis: share === max ? "percent" : "maximum" }
  return { amount: share, basis: "percent" }
}

/**
 * Can this shop region take the deposit? Only a provider that really moves
 * money counts: a cash or manual one would "pay" it for free.
 */
export function regionTakesDeposit(providerIds: readonly string[], currencyCode: string): boolean {
  return providerIds.some(
    (id) =>
      id.startsWith("pp_stripe") ||
      (id.startsWith("pp_payu") && currencyCode.toLowerCase() === "inr")
  )
}

/** Same rule, for the payment itself. */
export const isDepositProvider = (id: unknown): boolean =>
  /^pp_(stripe|payu)/.test(String(id ?? ""))

export type RequestVariant = {
  id: string
  title: string | null
  product: { id: string; title: string | null; thumbnail: string | null }
  options: { label: string; value: string }[]
}

export type SpecForChoices = {
  accepting_custom_orders?: boolean | null
  colors?: { name: string; available?: boolean }[] | null
  options?:
    | {
        key: string
        label?: string | null
        variant_ids?: string[] | null
        values?:
          | {
              label: string
              available?: boolean
              price_per_piece?: unknown
              setup_fee?: unknown
              price_currency_code?: string | null
            }[]
          | null
      }[]
    | null
} | null

/** What a picked extra adds to the listed price: on every piece, and once. */
export type ExtraPrice = { currency_code: string; per_piece: number; once: number }

/**
 * The listed price of a request: each priced line at its quantity, plus its
 * priced extras in the same currency. Lines with no price are left out; null
 * when none has one.
 */
export function listedTotal(
  lines: { quantity: number; unit_price: number | null; extras?: ExtraPrice[] }[],
  currencyCode: string
): number | null {
  const priced = lines.filter((l) => l.unit_price !== null && Number.isFinite(l.unit_price) && l.unit_price > 0)
  if (!priced.length) return null
  return priced.reduce((sum, l) => {
    const extras = (l.extras ?? []).filter((e) => e.currency_code === currencyCode.toLowerCase())
    const each = Number(l.unit_price) + extras.reduce((n, e) => n + e.per_piece, 0)
    return sum + each * l.quantity + extras.reduce((n, e) => n + e.once, 0)
  }, 0)
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/**
 * The extras a buyer picked on the product page ("Embroidery: cuff only"),
 * checked against what the partner really offers on THIS piece. Anything the
 * product does not have is refused, never carried as free text.
 */
export function resolveChoices(
  spec: SpecForChoices,
  variantId: string,
  picked: { color?: string | null; choices?: Record<string, string> | null }
):
  | { ok: true; options: { label: string; value: string }[]; prices: ExtraPrice[] }
  | { ok: false; problem: string } {
  const wanted = Object.entries(picked.choices ?? {}).filter(([, v]) => String(v ?? "").trim())
  const color = String(picked.color ?? "").trim()
  if (!wanted.length && !color) return { ok: true, options: [], prices: [] }
  if (!spec?.accepting_custom_orders) {
    return { ok: false, problem: "This piece has no extras to choose." }
  }
  const out: { label: string; value: string }[] = []
  const prices: ExtraPrice[] = []
  if (color) {
    const hit = (spec.colors ?? []).find((c) => c.available !== false && same(c.name, color))
    if (!hit) return { ok: false, problem: "That colour is not offered on this piece." }
    out.push({ label: "Colour", value: hit.name })
  }
  for (const [key, value] of wanted) {
    const group = (spec.options ?? []).find((o) => o.key === key)
    const only = Array.isArray(group?.variant_ids) ? group!.variant_ids! : []
    const hit =
      group && (!only.length || only.includes(variantId))
        ? (group.values ?? []).find((v) => v.available !== false && same(v.label, String(value)))
        : null
    if (!group || !hit) return { ok: false, problem: "One of the extras is not offered on this piece." }
    out.push({ label: group.label ?? group.key, value: hit.label })
    if (hit.price_currency_code) {
      prices.push({
        currency_code: hit.price_currency_code.toLowerCase(),
        per_piece: Number(hit.price_per_piece ?? 0) || 0,
        once: Number(hit.setup_fee ?? 0) || 0,
      })
    }
  }
  return { ok: true, options: out, prices }
}

/** "Pashmina shawl · Twill", or "Pashmina shawl and 2 more pieces". */
export function requestTitle(lines: { title: string; variant_title?: string | null }[]): string {
  if (!lines.length) return "Buying request from your shop"
  const first = quoteLineTitle(lines[0].title, lines[0].variant_title)
  const more = lines.length - 1
  const title = more ? `${first} and ${more} more ${more === 1 ? "piece" : "pieces"}` : first
  return title.slice(0, 200)
}

export type DepositStatus =
  | "awaiting_payment"
  | "held"
  | "credited"
  | "refunding"
  | "refunded"
  | "refund_failed"

export type RefundReason =
  | "declined"
  | "no_quote"
  | "quote_expired"
  | "quote_withdrawn"
  | "closed"
  | "replaced"
  | "order_cancelled"
  | "not_creditable"
  | "staff"

export type ClockQuote = {
  status?: string | null
  expires_at?: Date | string | null
  quoted_at?: Date | string | null
  created_at?: Date | string | null
  /** When it was revoked or replaced. */
  ended_at?: Date | string | null
}

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
/** An acceptance that began a moment before the quote ran out still finds its deposit. */
export const QUOTE_EXPIRY_GRACE_MS = HOUR
/** After a quote is taken back, how long the shop has to send another. */
export const REPLACEMENT_WAIT_MS = DAY
/** A quote saved without an end date holds the deposit this long, no longer. */
export const OPEN_ENDED_QUOTE_DAYS = 30

const ms = (v: Date | string | null | undefined): number => {
  const t = v ? new Date(v).getTime() : NaN
  return Number.isFinite(t) ? t : 0
}

/** The day a quote stops being on offer, as far as the deposit goes. */
export const quoteEndsAt = (q: ClockQuote): number =>
  ms(q.expires_at) || (ms(q.quoted_at) || ms(q.created_at)) + OPEN_ENDED_QUOTE_DAYS * DAY

/**
 * When a paid deposit goes back by itself, and why:
 *
 * - nobody quoted: on `refund_due_at` (7 days after paying);
 * - quoted: when the last quote still on offer runs out (a newer quote moves it);
 * - every quote taken back: a day after the last one, and never before
 *   `refund_due_at`, so the shop can send a corrected one.
 */
export function depositClock(
  deposit: { refund_due_at?: Date | string | null },
  quotes: ClockQuote[]
): { due_at: Date | null; reason: RefundReason; quoted: boolean } {
  const sent = quotes.filter((q) => q.status !== "draft")
  const firstDue = ms(deposit.refund_due_at)
  const active = sent.filter((q) => q.status !== "revoked" && q.status !== "superseded")
  const ended = sent.filter((q) => q.status === "revoked" || q.status === "superseded")
  const lastEnded = ended.length ? Math.max(...ended.map((q) => ms(q.ended_at))) + REPLACEMENT_WAIT_MS : 0
  if (active.length) {
    const runsOut = Math.max(...active.map(quoteEndsAt))
    return { due_at: new Date(runsOut + QUOTE_EXPIRY_GRACE_MS), reason: "quote_expired", quoted: true }
  }
  if (ended.length) return { due_at: new Date(Math.max(firstDue, lastEnded)), reason: "quote_withdrawn", quoted: false }
  return { due_at: firstDue ? new Date(firstDue) : null, reason: "no_quote", quoted: false }
}

/** After accepting, how long a buyer has to pay before the deposit goes back. */
export const ACCEPTED_UNPAID_DAYS = 7

/**
 * The buyer accepted, so the deposit is on their cart, but they never paid the
 * rest: when does it come off the cart and go back? Once the quote has run out
 * (or was taken back), and never less than a week after they accepted.
 */
export function unpaidAcceptanceDue(quote: ClockQuote & { accepted_at?: Date | string | null }): Date {
  const over =
    quote.status === "revoked" || quote.status === "superseded"
      ? ms(quote.ended_at) + REPLACEMENT_WAIT_MS
      : quoteEndsAt(quote) + QUOTE_EXPIRY_GRACE_MS
  return new Date(Math.max(over, ms(quote.accepted_at) + ACCEPTED_UNPAID_DAYS * DAY))
}

/** A session this young may be a buyer typing their card number right now. */
const FRESH_SESSION_MS = DAY

/** Is a payment on this cart made, or possibly on its way? */
export function paymentUnderWay(
  collection:
    | {
        payments?: { canceled_at?: Date | string | null }[] | null
        payment_sessions?:
          | { status?: string | null; data?: any; created_at?: Date | string | null; updated_at?: Date | string | null }[]
          | null
      }
    | null
    | undefined,
  now: Date
): boolean {
  if ((collection?.payments ?? []).some((p) => p && !p.canceled_at)) return true
  return (collection?.payment_sessions ?? []).some((s) => {
    if (!s || s.status === "canceled" || s.status === "error") return false
    if (s.status === "authorized" || s.status === "captured") return true
    // A bank debit can stay "processing" for days.
    if (s.data?.status === "processing" || s.data?.status === "requires_capture") return true
    return Math.max(ms(s.created_at), ms(s.updated_at)) > now.getTime() - FRESH_SESSION_MS
  })
}

/**
 * Should a paid deposit go back now, and why? Null = keep it.
 *
 * - Staff closed the request, or every maker asked said no, and no quote is on
 *   offer: back now. With "Ask JYT to step in" ticked, a "no" waits for the due
 *   date, because JYT is still looking for someone.
 * - Otherwise on the day `depositClock` says.
 */
export function refundDecision(input: {
  deposit: { status: string; refund_due_at?: Date | string | null }
  enquiry: { status: string; wants_jyt_help?: boolean | null }
  suppliers: { status: string }[]
  quotes: ClockQuote[]
  now: Date
}): RefundReason | null {
  if (input.deposit.status !== "held") return null
  const clock = depositClock(input.deposit, input.quotes)
  const passed = !!clock.due_at && clock.due_at.getTime() <= input.now.getTime()
  if (clock.quoted) return passed ? "quote_expired" : null
  if (input.enquiry.status === "closed" || input.enquiry.status === "cancelled") return "closed"
  const allSaidNo = input.suppliers.length > 0 && input.suppliers.every((s) => s.status === "declined")
  if (allSaidNo && !input.enquiry.wants_jyt_help) return "declined"
  if (passed) return allSaidNo ? "declined" : clock.reason
  return null
}

/**
 * Can the deposit come off this cart? Only in the same currency, and only when
 * something is left to pay. Otherwise it goes back instead.
 */
export function creditProblem(
  deposit: { amount: number; currency_code: string },
  cart: { total: number; currency_code: string }
): string | null {
  if (deposit.currency_code.toLowerCase() !== cart.currency_code.toLowerCase()) return "other currency"
  if (!(cart.total > deposit.amount)) return "order smaller than the deposit"
  return null
}

/** The reference on the cart credit line that takes the deposit off an order. */
export const DEPOSIT_CREDIT_REFERENCE = "enquiry-deposit"
