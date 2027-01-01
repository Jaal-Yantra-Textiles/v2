/**
 * One spelling per courier. Staff type "India Post", an old row says
 * `india post`, the booking writes `india_post`: all three are one courier, and
 * everything that follows a parcel asks this file which.
 */
const INDIA_POST = /^india[\s_-]*post$/

/** The id we store for a courier name as typed: trimmed, lower case, India Post as `india_post`. */
export function carrierId(carrier: unknown): string {
  const c = String(carrier ?? "").trim().toLowerCase()
  return INDIA_POST.test(c) ? "india_post" : c
}

/** How `india_post` was written on rows saved before it had one spelling. For exact-match filters. */
export const INDIA_POST_SPELLINGS = ["india_post", "india post", "indiapost", "india-post"]

export const isIndiaPost = (carrier: unknown): boolean => carrierId(carrier) === "india_post"

/**
 * A parcel number as we store and compare it: no spaces, capitals. India Post
 * sends `NA123456789IN`; a person types `na123456789in `.
 */
export function parcelNumber(awb: unknown): string {
  return String(awb ?? "").replace(/\s+/g, "").toUpperCase()
}

/** Two numbers name the same parcel. */
export const sameParcelNumber = (a: unknown, b: unknown): boolean => !!parcelNumber(a) && parcelNumber(a) === parcelNumber(b)

/** Spellings an exact-match lookup should try, for rows saved before numbers were capitalised. */
export function parcelNumberSpellings(awb: unknown): string[] {
  const typed = String(awb ?? "").trim()
  const n = parcelNumber(typed)
  return [...new Set([typed, n, n.toLowerCase()])].filter(Boolean)
}
