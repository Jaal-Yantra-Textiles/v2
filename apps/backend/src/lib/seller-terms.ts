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

export const TERMS_HISTORY_KEY = "terms_acceptance_history"

export type TermsStatus = {
  current_version: string
  url: string
  accepted_version: string | null
  accepted_at: string | null
  /** True until the partner has accepted the CURRENT version. */
  needs_acceptance: boolean
}

/** PURE — where a partner stands on the published terms. */
export function termsStatus(metadata: any, current: string = SELLER_TERMS_VERSION): TermsStatus {
  const a = (metadata as any)?.[TERMS_ACCEPTANCE_KEY] as Partial<TermsAcceptance> | undefined
  const accepted_version = typeof a?.version === "string" ? a.version : null
  return {
    current_version: current,
    url: SELLER_TERMS_URL,
    accepted_version,
    accepted_at: typeof a?.accepted_at === "string" ? a.accepted_at : null,
    needs_acceptance: accepted_version !== current,
  }
}

/**
 * PURE — the partner metadata after accepting `acceptance`: the new record on
 * `terms_acceptance`, the one it replaces kept in `terms_acceptance_history`
 * (a record of what they agreed to and when; nothing is dropped).
 */
export function withTermsAccepted(metadata: any, acceptance: TermsAcceptance): Record<string, unknown> {
  const meta = { ...((metadata as any) || {}) }
  const prev = meta[TERMS_ACCEPTANCE_KEY]
  const history = Array.isArray(meta[TERMS_HISTORY_KEY]) ? [...meta[TERMS_HISTORY_KEY]] : []
  if (prev && typeof prev === "object") history.push(prev)
  meta[TERMS_ACCEPTANCE_KEY] = acceptance
  if (history.length) meta[TERMS_HISTORY_KEY] = history
  return meta
}
