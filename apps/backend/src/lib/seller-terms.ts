/**
 * The seller and maker terms (jaalyantra.com/seller-terms): payments, merchant
 * of record, charges, returns and verification. A partner accepts them by
 * ticking "I accept" at sign-up; the acceptance is kept on
 * `partner.metadata.terms_acceptance` as a record (it decides nothing).
 */
export const TERMS_ACCEPTANCE_KEY = "terms_acceptance"
export const SELLER_TERMS_URL = "https://www.jaalyantra.com/seller-terms"
/** Bump with every change to the published terms. */
export const SELLER_TERMS_VERSION = "2026-12-07"

export type TermsAcceptance = {
  version: string
  url: string
  accepted_at: string
  ip: string | null
  user_agent: string | null
}

/** PURE — the acceptance record: version, time, and where it came from. */
export function termsAcceptance(
  version: string,
  headers: Record<string, unknown> | undefined,
  ip?: string | null,
  now: Date = new Date()
): TermsAcceptance {
  const forwarded = String(headers?.["x-forwarded-for"] ?? "").split(",")[0].trim()
  const ua = String(headers?.["user-agent"] ?? "").slice(0, 300)
  return {
    version,
    url: SELLER_TERMS_URL,
    accepted_at: now.toISOString(),
    ip: forwarded || ip || null,
    user_agent: ua || null,
  }
}
