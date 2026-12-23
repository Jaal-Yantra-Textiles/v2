/**
 * Store credit, admin side: the pure parts of the Store credits page (checking
 * the give form, filtering the list, money). No React, no network.
 *
 * The server decides scope, who pays and what is left. These helpers only stop
 * an obviously wrong form before it is sent and narrow the rows it returned.
 */

export type StoreCreditScope = "network" | "partner"
export type StoreCreditStatus = "active" | "spent" | "expired" | "voided"

/** One row of GET /admin/store-credits. */
export type AdminStoreCredit = {
  id: string
  customer_id: string
  customer_email: string
  currency_code: string
  amount: number
  remaining: number
  status: StoreCreditStatus
  scope: StoreCreditScope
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
  account_id: string
}

export const MAX_CREDIT_AMOUNT = 10_000_000
export const MAX_NOTE_LENGTH = 1000
export const MAX_VOID_REASON_LENGTH = 500

export const STATUS_LABEL: Record<StoreCreditStatus, string> = {
  active: "Active",
  spent: "Used up",
  expired: "Expired",
  voided: "Cancelled",
}

export const statusColor = (status: StoreCreditStatus): "green" | "grey" | "orange" | "red" =>
  status === "active" ? "green" : status === "spent" ? "grey" : status === "expired" ? "orange" : "red"

/** ₹1,500 or ₹1,500.50: never hides paise that are there, never adds .00. */
export const creditMoney = (amount: number | null | undefined, currencyCode = "inr"): string => {
  const n = Math.round(((Number(amount) || 0) + Number.EPSILON) * 100) / 100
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
    return `${n.toLocaleString("en-IN")} ${code}`
  }
}

/** Only a credit with something left, that still works, can be cancelled. */
export const canVoidCredit = (c: Pick<AdminStoreCredit, "status" | "remaining">): boolean =>
  c.status === "active" && Number(c.remaining) > 0

/** What was spent of one credit. */
export const creditUsed = (c: Pick<AdminStoreCredit, "amount" | "remaining" | "voided_amount">): number =>
  Math.round(
    (Math.max(
      0,
      (Number(c.amount) || 0) - Math.max(0, Number(c.remaining) || 0) - Math.max(0, Number(c.voided_amount) || 0)
    ) +
      Number.EPSILON) *
      100
  ) / 100

export type CreditListFilter = { statuses?: string[]; scopes?: string[]; search?: string }

/**
 * Narrow the rows the server returned. Status is worked out by the server per
 * row (from the ledger), so it cannot be asked for in the query; an empty
 * choice means "all".
 */
export const filterCredits = <T extends Pick<AdminStoreCredit, "status" | "scope" | "customer_email" | "note">>(
  credits: T[],
  filter: CreditListFilter
): T[] => {
  const statuses = filter.statuses ?? []
  const scopes = filter.scopes ?? []
  const q = String(filter.search ?? "").trim().toLowerCase()
  return credits.filter(
    (c) =>
      (!statuses.length || statuses.includes(c.status)) &&
      (!scopes.length || scopes.includes(c.scope)) &&
      (!q || c.customer_email.toLowerCase().includes(q) || String(c.note ?? "").toLowerCase().includes(q))
  )
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

/** A picked day ("2027-03-31") as the last moment of that day, local time, in ISO. Null when it is not a real date. */
export const expiryDayToIso = (day: string): string | null => {
  const m = DATE_RE.exec(String(day ?? "").trim())
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const end = new Date(y, mo - 1, d, 23, 59, 59, 999)
  if (end.getFullYear() !== y || end.getMonth() !== mo - 1 || end.getDate() !== d) return null
  return end.toISOString()
}

export type AdminGiveForm = {
  scope: StoreCreditScope | ""
  partner_id: string
  email: string
  amount: string
  note: string
  expiry: string
}

/** What POST /admin/store-credits takes, before `preview` or `confirm` is added. */
export type AdminGiveBody = {
  scope: StoreCreditScope
  partner_id?: string
  email: string
  amount: number
  note?: string
  expires_at?: string
}

export type AdminGiveProblems = Partial<Record<keyof AdminGiveForm, string>>

/** Step 1: where the credit works. */
export const checkScopeStep = (form: Pick<AdminGiveForm, "scope" | "partner_id">): AdminGiveProblems => {
  const problems: AdminGiveProblems = {}
  if (form.scope !== "network" && form.scope !== "partner") problems.scope = "Choose where the credit works."
  else if (form.scope === "partner" && !String(form.partner_id ?? "").trim()) {
    problems.partner_id = "Choose the partner whose store it is for."
  }
  return problems
}

/** Step 2: who gets it and how much. */
export const checkCreditStep = (
  form: Pick<AdminGiveForm, "email" | "amount" | "note" | "expiry">,
  now: Date = new Date()
): AdminGiveProblems => {
  const problems: AdminGiveProblems = {}

  const email = String(form.email ?? "").trim()
  if (!email) problems.email = "Enter the customer's email address."
  else if (!EMAIL_RE.test(email) || email.length > 320) problems.email = "That is not an email address."

  const raw = String(form.amount ?? "").trim().replace(/,/g, "")
  const amount = Number(raw)
  if (!raw) problems.amount = "Enter how much credit to give."
  else if (!/^\d*\.?\d+$/.test(raw) || !(amount > 0)) problems.amount = "The amount must be a number more than 0."
  else if (!/^\d*(\.\d{1,2})?$/.test(raw)) problems.amount = "Use at most two decimal places."
  else if (amount > MAX_CREDIT_AMOUNT) problems.amount = "That is more than can be given in one credit."

  if (String(form.note ?? "").trim().length > MAX_NOTE_LENGTH) {
    problems.note = "The note is too long. Keep it under 1,000 characters."
  }

  const day = String(form.expiry ?? "").trim()
  if (day) {
    const iso = expiryDayToIso(day)
    if (!iso) problems.expiry = "That is not a date."
    else if (new Date(iso).getTime() <= now.getTime()) problems.expiry = "That day is already over. Pick today or later."
  }
  return problems
}

/**
 * The request body for a checked form. A network credit never carries a
 * partner, even if one was picked before the scope was changed back.
 */
export const buildGiveBody = (form: AdminGiveForm, now: Date = new Date()): AdminGiveBody | null => {
  if (Object.keys(checkScopeStep(form)).length || Object.keys(checkCreditStep(form, now)).length) return null
  const note = form.note.trim()
  const expiresAt = form.expiry.trim() ? expiryDayToIso(form.expiry) : null
  return {
    scope: form.scope as StoreCreditScope,
    ...(form.scope === "partner" ? { partner_id: form.partner_id.trim() } : {}),
    email: form.email.trim().toLowerCase(),
    amount: Number(form.amount.trim().replace(/,/g, "")),
    ...(note ? { note } : {}),
    ...(expiresAt ? { expires_at: expiresAt } : {}),
  }
}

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
