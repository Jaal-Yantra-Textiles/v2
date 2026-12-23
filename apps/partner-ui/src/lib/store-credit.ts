/**
 * Store credit a partner gives for their own store: the pure parts of the
 * screen (money, totals, checking the form). No React, no network.
 *
 * The server decides everything that matters (scope, who pays, what is left).
 * These helpers only stop an obviously wrong form before it is sent and add up
 * the rows the server returned.
 */

export type StoreCreditStatus = "active" | "spent" | "expired" | "voided"

/** One row of GET /partners/store-credits. */
export type StoreCredit = {
  id: string
  customer_email: string
  currency_code: string
  /** What was given. */
  amount: number
  /** What is left to spend. */
  remaining: number
  status: StoreCreditStatus
  scope: "network" | "partner"
  partner_id: string | null
  funded_by: "jyt" | "partner"
  note: string | null
  expires_at: string | null
  voided_at: string | null
  void_reason: string | null
  voided_amount: number | null
  created_by: string | null
  created_by_type: string
  email_sent_at: string | null
  created_at: string | null
}

/** Same ceiling as the server's validator. */
export const MAX_CREDIT_AMOUNT = 10_000_000
export const MAX_NOTE_LENGTH = 1000

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

/** ₹1,500 or ₹1,500.50. Never hides paise that are there, never adds .00. */
export const creditMoney = (amount: number, currencyCode = "inr"): string => {
  const n = round2(Number(amount) || 0)
  const code = String(currencyCode || "inr").toUpperCase()
  const fraction = Number.isInteger(n) ? 0 : 2
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: code,
      minimumFractionDigits: fraction,
      maximumFractionDigits: fraction,
    }).format(n)
  } catch {
    // A code Intl cannot format must not blank the amount.
    return `${n.toLocaleString("en-IN")} ${code}`
  }
}

export type StoreCreditTotals = {
  /** Everything given, cancelled or not. */
  given: number
  /** What customers can still spend: only credits that are active. */
  left: number
  /** What customers have spent. */
  used: number
  /** How many credits can still be spent. */
  active: number
}

/**
 * Totals over the rows on screen. "Used" is what was given minus what is left
 * minus what was cancelled; an expired credit's leftover is neither used nor
 * left to spend.
 */
export const storeCreditTotals = (credits: StoreCredit[]): StoreCreditTotals => {
  let given = 0
  let left = 0
  let used = 0
  let active = 0
  for (const c of credits) {
    const amount = Number(c.amount) || 0
    const remaining = Math.max(0, Number(c.remaining) || 0)
    const cancelled = Math.max(0, Number(c.voided_amount) || 0)
    given += amount
    used += Math.max(0, amount - remaining - cancelled)
    if (c.status === "active") {
      left += remaining
      active += 1
    }
  }
  return { given: round2(given), left: round2(left), used: round2(used), active }
}

/** What was spent of one credit. */
export const creditUsed = (c: Pick<StoreCredit, "amount" | "remaining" | "voided_amount">): number =>
  round2(
    Math.max(0, (Number(c.amount) || 0) - Math.max(0, Number(c.remaining) || 0) - Math.max(0, Number(c.voided_amount) || 0))
  )

/** Only a credit with something left, that still works, can be cancelled. */
export const canVoidCredit = (c: Pick<StoreCredit, "status" | "remaining">): boolean =>
  c.status === "active" && Number(c.remaining) > 0

export const creditStatusColor = (status: StoreCreditStatus): "green" | "grey" | "orange" | "red" =>
  status === "active" ? "green" : status === "spent" ? "grey" : status === "expired" ? "orange" : "red"

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

/**
 * A day picked in a date field ("2027-03-31") as the last moment of that day
 * where the partner is, in ISO. The credit works through the whole day they
 * picked. Null when it is not a real date.
 */
export const expiryDayToIso = (day: string): string | null => {
  const m = DATE_RE.exec(String(day ?? "").trim())
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const end = new Date(y, mo - 1, d, 23, 59, 59, 999)
  // new Date(2027, 1, 31) rolls over to March: that is not the day that was typed.
  if (end.getFullYear() !== y || end.getMonth() !== mo - 1 || end.getDate() !== d) return null
  return end.toISOString()
}

export type GiveCreditForm = { email: string; amount: string; note: string; expiry: string }

export type GiveCreditProblem =
  | "emailMissing"
  | "emailInvalid"
  | "amountMissing"
  | "amountInvalid"
  | "amountTooPrecise"
  | "amountTooLarge"
  | "noteTooLong"
  | "expiryInvalid"
  | "expiryPast"

/** What POST /partners/store-credits takes, before `preview` or `confirm` is added. */
export type GiveCreditBody = { email: string; amount: number; note?: string; expires_at?: string }

export type GiveCreditCheck =
  | { ok: true; body: GiveCreditBody }
  | { ok: false; problems: Partial<Record<keyof GiveCreditForm, GiveCreditProblem>> }

/** Check the form and build the request body. Each field gets at most one problem. */
export const checkGiveCreditForm = (form: GiveCreditForm, now: Date = new Date()): GiveCreditCheck => {
  const problems: Partial<Record<keyof GiveCreditForm, GiveCreditProblem>> = {}

  const email = String(form.email ?? "").trim().toLowerCase()
  if (!email) problems.email = "emailMissing"
  else if (!EMAIL_RE.test(email) || email.length > 320) problems.email = "emailInvalid"

  const rawAmount = String(form.amount ?? "").trim().replace(/,/g, "")
  const amount = Number(rawAmount)
  if (!rawAmount) problems.amount = "amountMissing"
  else if (!/^\d*\.?\d+$/.test(rawAmount) || !(amount > 0)) problems.amount = "amountInvalid"
  else if (!/^\d*(\.\d{1,2})?$/.test(rawAmount)) problems.amount = "amountTooPrecise"
  else if (amount > MAX_CREDIT_AMOUNT) problems.amount = "amountTooLarge"

  const note = String(form.note ?? "").trim()
  if (note.length > MAX_NOTE_LENGTH) problems.note = "noteTooLong"

  const day = String(form.expiry ?? "").trim()
  let expiresAt: string | null = null
  if (day) {
    expiresAt = expiryDayToIso(day)
    if (!expiresAt) problems.expiry = "expiryInvalid"
    else if (new Date(expiresAt).getTime() <= now.getTime()) problems.expiry = "expiryPast"
  }

  if (Object.keys(problems).length) return { ok: false, problems }
  return {
    ok: true,
    body: {
      email,
      amount,
      ...(note ? { note } : {}),
      ...(expiresAt ? { expires_at: expiresAt } : {}),
    },
  }
}

/** The email part of a real give, as the server reports it. */
export type CreditEmailOutcome = { sent: boolean; to: string | null; reason: string | null }

/**
 * The key that makes a retried give safe. The same checked credit keeps its
 * key, so pressing Give again after a dropped connection returns the credit
 * that was already given instead of making a second one. A credit that was
 * changed and checked again is a different credit and gets a new key.
 */
export const idempotencyKeyFor = <B>(
  last: { key: string; body: B } | null | undefined,
  body: B,
  makeKey: () => string
): string => (last && JSON.stringify(last.body) === JSON.stringify(body) ? last.key : makeKey())

/**
 * Was the customer emailed about this credit?
 *
 * Only the server's own word counts, so the screen never claims an email that
 * did not go out. A replay (`replayed: true`, the same give sent twice) sends
 * no second email by design; what matters then is whether the FIRST give was
 * emailed, which is stamped on the credit itself.
 */
export const giveWasEmailed = (
  result:
    | { replayed?: unknown; email?: { sent?: unknown } | null; grant?: { email_sent_at?: string | null } | null }
    | null
    | undefined
): boolean => (result?.replayed === true ? Boolean(result.grant?.email_sent_at) : result?.email?.sent === true)

/** The server refused a give because the partner reached the daily number of gives (HTTP 429). */
export const isGiveRateLimited = (error: unknown): boolean => Number((error as any)?.status) === 429
