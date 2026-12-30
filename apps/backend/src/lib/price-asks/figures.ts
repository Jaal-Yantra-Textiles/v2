/** PURE — the sums around a buyer's own price (#2984). Staff only. */

export type AskBasis = "piece" | "total"
export type Figure = { amount: number; basis: AskBasis }

export type QuotedFigures = { currency_code: string; pieces: number; per_piece: number | null; total: number | null }

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const cents = (n: number) => Math.round(n * 100) / 100

/**
 * What the quote says now, both ways a buyer can put it: the average price of
 * a piece, and the whole amount on their page (goods, freight and tax).
 */
export function quotedFigures(quote: any, lines: { quantity: unknown }[]): QuotedFigures {
  const pieces = lines.reduce((n, l) => n + (num(l.quantity) ?? 0), 0)
  const goods = num(quote.quoted_subtotal)
  const landed = num(quote.quoted_landed_total)
  const tax = quote.quoted_tax_inclusive ? 0 : num(quote.quoted_tax_total) ?? 0
  return {
    currency_code: String(quote.currency_code),
    pieces,
    per_piece: goods !== null && pieces > 0 ? cents(goods / pieces) : null,
    total: landed === null ? null : cents(landed + tax),
  }
}

export type Gap = { quoted: number; asked: number; difference: number; percent: number }

/** How far the ask is below (positive) or above (negative) the quote. Null when there is nothing to compare. */
export function askGap(ask: Figure & { currency_code: string }, quoted: QuotedFigures | null): Gap | null {
  if (!quoted || quoted.currency_code.toLowerCase() !== ask.currency_code.toLowerCase()) return null
  const now = ask.basis === "piece" ? quoted.per_piece : quoted.total
  if (!now) return null
  const difference = cents(now - ask.amount)
  return { quoted: now, asked: ask.amount, difference, percent: Math.round((difference / now) * 1000) / 10 }
}

/** Is the figure staff typed the buyer's own, said the same way or the other way round? */
export function isBuyersFigure(typed: Figure, ask: Figure, pieces: number): boolean {
  const total = (f: Figure) => (f.basis === "total" ? f.amount : f.amount * pieces)
  if (typed.basis === ask.basis) return Math.abs(typed.amount - ask.amount) < 0.005
  // Half a cent a piece is as close as a per-piece figure can say a total.
  return pieces > 0 && Math.abs(total(typed) - total(ask)) < Math.max(0.005, 0.005 * pieces)
}
