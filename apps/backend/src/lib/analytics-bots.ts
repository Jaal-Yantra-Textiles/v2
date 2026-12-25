/**
 * Is this visit from a program that says it is a program?
 *
 * Read from the user agent only. It catches crawlers and automated browsers
 * that announce themselves (search engines, SEO scanners, headless Chrome). It
 * does NOT catch a bot that copies a real browser's user agent; nothing here
 * guesses at those.
 *
 * Measured on production 2026-12-26: 11,555 of 47,027 stored visits matched,
 * 11,101 of them recorded as United States.
 */
const DECLARED_BOT =
  /(bot|crawler|crawl|spider|slurp)(?![a-z])|headless|lighthouse|pagespeed|facebookexternalhit|phantomjs|python-requests|scrapy|lightpanda|curl\/|wget\//i

/** Phone brand whose name ends in "bot". */
const NOT_A_BOT = /cubot/i

/**
 * Not a browser's user agent, and stored on production as one: "pc" (164
 * visits) and "android" (43), all crawling country paths from China.
 *
 * Deliberately a list and not a length rule: a script calling the endpoint
 * (`axios/1.x`, a server-side caller) is short too, and is not a crawler.
 */
const JUNK_USER_AGENTS = new Set(["pc", "android"])

export function isDeclaredBot(userAgent: string | null | undefined): boolean {
  const ua = (userAgent ?? "").trim()
  if (!ua) return true
  if (JUNK_USER_AGENTS.has(ua.toLowerCase())) return true
  if (NOT_A_BOT.test(ua)) return false
  return DECLARED_BOT.test(ua)
}

/** The word that gave it away, for a report line. */
export function botFamily(userAgent: string | null | undefined): string {
  const ua = (userAgent ?? "").trim()
  if (!ua) return "empty"
  if (JUNK_USER_AGENTS.has(ua.toLowerCase())) return `junk: ${ua.toLowerCase()}`
  const named = ua.match(/[a-z0-9._-]*(bot|crawler|crawl|spider|slurp)(?![a-z])/i)
  if (named) return named[0].toLowerCase()
  const other = ua.match(DECLARED_BOT)
  return other ? other[0].toLowerCase().replace(/\/$/, "") : "unknown"
}
