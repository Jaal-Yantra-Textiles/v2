/**
 * #2753 S2c — the arithmetic and the rules of a maker's estimate, kept pure so
 * the producer's request, the maker's form and the comparison all agree.
 *
 * Founder decisions (2026-12-04):
 * - the maker's own rate card FEEDS the estimate: rate × quantity + setup fee,
 *   with their lead days, pre-filled and editable;
 * - only CONFIRMED rates are prices (a derived rate is not the maker's word);
 * - once the maker submits, the estimate is FIRM for 14 days.
 */

export const ESTIMATE_FIRM_DAYS = 14
/** A producer asks at most this many makers at once. */
export const MAX_MAKERS_PER_REQUEST = 5
const DAY_MS = 24 * 60 * 60 * 1000

/** Units a quantity of finished pieces can be priced in directly. */
const PER_PIECE_UNITS = new Set(["piece", "set"])

export type EstimateFacets = {
  technique: string
  style_text?: string | null
  material?: string | null
  size?: string | null
  quantity: number
  complexity?: "simple" | "moderate" | "complex" | null
  finishes?: string[] | null
  /** What it is made from, from the producer's material step (see lib/sample.ts). */
  materials?: import("./sample").RequestMaterial[] | null
} & import("./request-details").RequestDetails

export type RateLike = {
  id: string
  technique: string
  unit: string
  min_qty?: number | null
  max_qty?: number | null
  currency_code?: string | null
  price_low: number | string
  price_high?: number | string | null
  setup_fee?: number | string | null
  lead_days?: number | null
  status?: string | null
  observed_at?: Date | string | null
}

export type EstimatePrefill = {
  /** null when the price is the maker's own earlier answer, not a saved rate. */
  rate_id: string | null
  unit: string
  currency_code: string
  unit_price: number
  setup_fee: number
  lead_days: number | null
  fits_quantity: boolean
  /** null when the rate is not per piece — quantity cannot be multiplied in. */
  total: number | null
}

const num = (v: unknown): number | null =>
  v === null || v === undefined || v === "" ? null : Number(v)

const fits = (r: RateLike, qty: number) =>
  (r.min_qty == null || qty >= r.min_qty) && (r.max_qty == null || qty <= r.max_qty)

/**
 * The maker's rate for this ask: same technique, CONFIRMED, preferring one
 * whose quantity band fits, then a per-piece unit, then the newest.
 */
export function pickRate(rates: RateLike[], facets: Pick<EstimateFacets, "technique" | "quantity">): RateLike | null {
  const candidates = rates.filter(
    (r) => r.technique === facets.technique && (r.status ?? "confirmed") === "confirmed"
  )
  if (!candidates.length) return null
  const score = (r: RateLike) =>
    (fits(r, facets.quantity) ? 4 : 0) +
    (PER_PIECE_UNITS.has(r.unit) ? 2 : 0) +
    (r.observed_at ? new Date(r.observed_at).getTime() / 1e15 : 0)
  return [...candidates].sort((a, b) => score(b) - score(a))[0]
}

/** unit_price × quantity + setup_fee, rounded to the rupee's paise. */
export function estimateTotal(unitPrice: number, quantity: number, setupFee = 0): number {
  return Math.round((unitPrice * quantity + (setupFee || 0)) * 100) / 100
}

/**
 * What the maker's form opens with. The LOW end of their range: the producer
 * asked a specific question, and the maker can raise it, but a pre-filled
 * high end would quietly overcharge every maker who just clicks submit.
 */
export function prefillFromRates(
  rates: RateLike[],
  facets: Pick<EstimateFacets, "technique" | "quantity">
): EstimatePrefill | null {
  const rate = pickRate(rates, facets)
  if (!rate) return null
  const unitPrice = Number(rate.price_low)
  const setup = num(rate.setup_fee) ?? 0
  const perPiece = PER_PIECE_UNITS.has(rate.unit)
  return {
    rate_id: rate.id,
    unit: rate.unit,
    currency_code: (rate.currency_code || "inr").toLowerCase(),
    unit_price: unitPrice,
    setup_fee: setup,
    lead_days: rate.lead_days ?? null,
    fits_quantity: fits(rate, facets.quantity),
    total: perPiece ? estimateTotal(unitPrice, facets.quantity, setup) : null,
  }
}

export function firmUntil(submittedAt: Date): Date {
  return new Date(submittedAt.getTime() + ESTIMATE_FIRM_DAYS * DAY_MS)
}

/** `turned_down` = accepted, then the maker declined the job it became (S2d). */
export type EstimateState = "awaiting" | "declined" | "firm" | "expired" | "accepted" | "turned_down"

type ResponseLike = {
  verdict?: string | null
  submitted_at?: Date | string | null
  firm_until?: Date | string | null
  accepted_at?: Date | string | null
  unit_price?: number | string | null
  indicative_price?: number | string | null
  metadata?: Record<string, any> | null
}

/** Where one maker's answer stands, as the producer's comparison shows it. */
export function estimateState(r: ResponseLike, now: Date): EstimateState {
  if (r.accepted_at) return "accepted"
  if (r.metadata?.declined_run_id) return "turned_down"
  if (!r.submitted_at || !r.verdict) return "awaiting"
  if (r.verdict === "cannot_make") return "declined"
  if (r.firm_until && new Date(r.firm_until).getTime() < now.getTime()) return "expired"
  return "firm"
}

/**
 * A maker's submitted estimate → the response columns. The total is always
 * computed here from its parts, never taken from the body, so the number the
 * producer sees is the arithmetic the maker can see.
 */
export function estimateFromSubmission(
  body: {
    verdict: "can_make" | "cannot_make" | "with_changes"
    unit_price?: number | null
    quantity?: number | null
    setup_fee?: number | null
    unit?: string | null
  },
  /** `quantity_fixed`: a sample. Its fabric, sizes and full order are for the pieces that were asked. */
  defaults: { quantity: number; unit?: string | null; quantity_fixed?: boolean },
  submittedAt: Date
): {
  quantity: number | null
  unit: string | null
  unit_price: number | null
  setup_fee: number | null
  indicative_price: number | null
  firm_until: Date | null
} {
  if (body.verdict === "cannot_make") {
    return { quantity: null, unit: null, unit_price: null, setup_fee: null, indicative_price: null, firm_until: null }
  }
  if (body.unit_price == null) {
    throw new Error("An estimate needs a price per piece (unit_price)")
  }
  if (defaults.quantity_fixed && body.quantity != null && body.quantity !== defaults.quantity) {
    throw new Error(`The producer asked for ${defaults.quantity} ${defaults.quantity === 1 ? "piece" : "pieces"}. Give your price for that many`)
  }
  const quantity = body.quantity ?? defaults.quantity
  const setup = body.setup_fee ?? 0
  return {
    quantity,
    unit: body.unit ?? defaults.unit ?? "piece",
    unit_price: body.unit_price,
    setup_fee: setup,
    indicative_price: estimateTotal(body.unit_price, quantity, setup),
    firm_until: firmUntil(submittedAt),
  }
}

/**
 * #2753 S2d — why this estimate cannot be accepted now, or null if it can.
 *
 * Only a FIRM estimate is a price: one the maker submitted, with a price, not
 * declined, and not past its 14 days. One request is one job, so once any of
 * its estimates is accepted the others cannot be.
 */
export function whyNotAcceptable(
  r: ResponseLike,
  siblings: ResponseLike[],
  now: Date
): string | null {
  if (siblings.some((s) => s.accepted_at)) {
    return "An estimate on this request has already been accepted"
  }
  if (r.metadata?.declined_run_id) return "This maker turned the job down"
  const state = estimateState(r, now)
  if (state === "awaiting") return "This maker has not sent their estimate yet"
  if (state === "declined") return "This maker said they cannot make it"
  if (state === "expired") return "This price has run out. Ask the maker for it again"
  if (r.unit_price == null || r.indicative_price == null) return "This estimate has no price"
  return null
}
