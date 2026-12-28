import { z } from "@medusajs/framework/zod"

/**
 * Store sign-ups — the checks and shapes that need no database.
 *
 * A visitor leaves their email in a store's sign-up box. The row belongs to
 * that store's website and nowhere else.
 */

/** Lower-case words joined by `_` or `-`: "home_signup", "pre_order". */
const TAG = /^[a-z0-9]+(?:[_-][a-z0-9]+)*$/
const tag = (max: number) => z.string().trim().toLowerCase().max(max).regex(TAG)

export const SIGNUP_DEFAULT_SOURCE = "home_signup"

/**
 * The hidden field. A person never sees it, so it arrives empty; a script
 * that fills every field fills this one too.
 */
export const SIGNUP_HONEYPOT_FIELD = "company"

/** POST /web/website/:domain/signup */
export const websiteSignupSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).email(),
  source: tag(40).optional(),
  interest: tag(40).optional(),
  page_url: z.string().trim().max(500).optional(),
  // Deliberately loose: a filled honeypot must not be told it was noticed.
  [SIGNUP_HONEYPOT_FIELD]: z.any().optional(),
})

export type WebsiteSignupBody = z.infer<typeof websiteSignupSchema>

/** A filled hidden field means a script sent this. */
export const isBotSignup = (body: Record<string, unknown> | null | undefined): boolean => {
  const trap = body?.[SIGNUP_HONEYPOT_FIELD]
  if (trap === undefined || trap === null) return false
  return typeof trap === "string" ? trap.trim() !== "" : true
}

export type SignupInput = {
  email: string
  source: string
  interest: string | null
  page_url: string | null
}

export const signupInputOf = (body: WebsiteSignupBody): SignupInput => ({
  email: body.email.trim().toLowerCase(),
  source: body.source || SIGNUP_DEFAULT_SOURCE,
  interest: body.interest || null,
  page_url: body.page_url || null,
})

/**
 * What every accepted request gets back — a first sign-up, a repeat, an
 * address that had unsubscribed, a bot. Identical on purpose: the answer must
 * never tell a caller whether an address was already on the list.
 */
export const SIGNUP_ACCEPTED = Object.freeze({ ok: true as const, message: "You're on the list." })

export type SignupRow = {
  id: string
  website_id: string
  email: string
  status: string
  source: string
  interest: string | null
  page_url: string | null
  signup_count: number
  last_signup_at: Date | string
  unsubscribed_at: Date | string | null
  created_at: Date | string
}

const iso = (v: Date | string | null | undefined): string | null =>
  v ? new Date(v).toISOString() : null

/** One sign-up as the partner sees it: flat, so it drops straight into a sheet. */
export const signupView = (row: SignupRow) => ({
  id: row.id,
  email: row.email,
  status: row.status,
  source: row.source,
  interest: row.interest ?? null,
  page_url: row.page_url ?? null,
  signup_count: row.signup_count,
  signed_up_at: iso(row.created_at),
  last_signup_at: iso(row.last_signup_at),
  unsubscribed_at: iso(row.unsubscribed_at),
})

export type SignupView = ReturnType<typeof signupView>

export const SIGNUP_CSV_COLUMNS = [
  "email",
  "status",
  "source",
  "interest",
  "signed_up_at",
  "last_signup_at",
  "unsubscribed_at",
  "signup_count",
  "page_url",
] as const

/**
 * One CSV cell. Visitors type these values, and a spreadsheet runs a cell
 * that starts with = + - @ as a formula, so those get a leading apostrophe.
 */
export const csvCell = (value: unknown): string => {
  let s = value === null || value === undefined ? "" : String(value)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export const signupsCsv = (rows: SignupView[]): string =>
  [
    SIGNUP_CSV_COLUMNS.join(","),
    ...rows.map((r) => SIGNUP_CSV_COLUMNS.map((c) => csvCell(r[c])).join(",")),
  ].join("\r\n") + "\r\n"

export type SignupListFilters = {
  status?: "subscribed" | "unsubscribed"
  interest?: string
  search?: string
}

/** Filters from a query string; anything unrecognised is dropped, never trusted. */
export const signupFiltersOf = (q: Record<string, unknown>): SignupListFilters => {
  const out: SignupListFilters = {}
  if (q.status === "subscribed" || q.status === "unsubscribed") out.status = q.status
  if (typeof q.interest === "string" && TAG.test(q.interest.trim().toLowerCase())) {
    out.interest = q.interest.trim().toLowerCase()
  }
  if (typeof q.q === "string" && q.q.trim()) out.search = q.q.trim().toLowerCase().slice(0, 254)
  return out
}

/** `%` and `_` typed into the search box are text, not wildcards. */
export const likePattern = (search: string): string =>
  `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
