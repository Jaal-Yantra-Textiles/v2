/**
 * A buying request sent from a partner's own shop (#2984): the PURE rules.
 *
 * A buyer picks pieces on the shop, pays a small refundable deposit, and the
 * request goes to that shop's partner as an ordinary buying request. No
 * container here, so every money decision below can be tested on its own.
 */
import { quoteLineTitle } from "./enquiry"

/** What the deposit is, in rupees; abroad it is this at today's rate. */
export const DEPOSIT_INR = 200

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

/** ₹200 in another currency, rounded to what that currency can be charged in. */
export function depositAmount(rate: number, currencyCode: string): number {
  if (!Number.isFinite(rate) || rate <= 0) throw new Error("No exchange rate for the deposit")
  let digits = 2
  try {
    digits =
      new Intl.NumberFormat("en", { style: "currency", currency: currencyCode.toUpperCase() })
        .resolvedOptions().maximumFractionDigits ?? 2
  } catch {
    // Not a code Intl knows: two decimals, like every other price here.
  }
  const f = 10 ** Math.min(digits, 2)
  return Math.round(DEPOSIT_INR * rate * f) / f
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
        values?: { label: string; available?: boolean }[] | null
      }[]
    | null
} | null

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
): { ok: true; options: { label: string; value: string }[] } | { ok: false; problem: string } {
  const wanted = Object.entries(picked.choices ?? {}).filter(([, v]) => String(v ?? "").trim())
  const color = String(picked.color ?? "").trim()
  if (!wanted.length && !color) return { ok: true, options: [] }
  if (!spec?.accepting_custom_orders) {
    return { ok: false, problem: "This piece has no extras to choose." }
  }
  const out: { label: string; value: string }[] = []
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
  }
  return { ok: true, options: out }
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
  | "closed"
  | "replaced"
  | "order_cancelled"
  | "not_creditable"
  | "staff"

/** A quote the buyer was really sent. A draft was not, a revoked one is gone. */
export const isSentQuote = (q: { status?: string | null }): boolean =>
  q?.status !== "draft" && q?.status !== "revoked"

/**
 * Should a held deposit go back now, and why? Null = keep it.
 *
 * - A quote was sent: keep. It comes off the order if they buy.
 * - Staff closed the request, or every maker asked said no: back now. With
 *   "Ask JYT to step in" ticked, a "no" waits for the due date, because JYT is
 *   still looking for someone.
 * - Nobody quoted by the due date: back.
 */
export function refundDecision(input: {
  deposit: { status: string; refund_due_at?: Date | string | null }
  enquiry: { status: string; wants_jyt_help?: boolean | null }
  suppliers: { status: string }[]
  quotes: { status?: string | null }[]
  now: Date
}): RefundReason | null {
  if (input.deposit.status !== "held") return null
  if (input.quotes.some(isSentQuote)) return null
  if (input.enquiry.status === "closed" || input.enquiry.status === "cancelled") return "closed"
  const allSaidNo = input.suppliers.length > 0 && input.suppliers.every((s) => s.status === "declined")
  if (allSaidNo && !input.enquiry.wants_jyt_help) return "declined"
  const due = input.deposit.refund_due_at ? new Date(input.deposit.refund_due_at) : null
  if (due && due.getTime() <= input.now.getTime()) return allSaidNo ? "declined" : "no_quote"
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
