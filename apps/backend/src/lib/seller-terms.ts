/**
 * The seller and maker terms (jaalyantra.com/seller-terms): payments, merchant
 * of record, charges, returns and verification. A partner accepts them by
 * ticking "I accept" at sign-up; the acceptance is kept on
 * `partner.metadata.terms_acceptance` as a record (it decides nothing).
 */
export const TERMS_ACCEPTANCE_KEY = "terms_acceptance"
export const SELLER_TERMS_URL = "https://www.jaalyantra.com/seller-terms"
/** Bump with every change to the published terms. */
export const SELLER_TERMS_VERSION = "2026-12-11"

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

/* ────────────────────────────────────────────────────────────────────────
 * #2732 — SUPPLY TERMS: "Making and supplying for JYT". A second, separate
 * document for partners JYT sends work to (inventory orders, production
 * runs): pay 15 days after receipt + QC, remake-or-no-pay on a failed QC,
 * designs stay JYT's. Recorded on its own metadata keys so accepting one
 * document never counts as accepting the other.
 * ──────────────────────────────────────────────────────────────────────── */

export type TermsKind = "seller" | "supply"

export const SUPPLY_TERMS_URL = "https://www.jaalyantra.com/supply-terms"
export const SUPPLY_TERMS_VERSION = "2026-12-09"
export const SUPPLY_TERMS_ACCEPTANCE_KEY = "supply_terms_acceptance"
export const SUPPLY_TERMS_HISTORY_KEY = "supply_terms_acceptance_history"

export const TERMS_DOCS: Record<
  TermsKind,
  { version: string; url: string; key: string; historyKey: string }
> = {
  seller: {
    version: SELLER_TERMS_VERSION,
    url: SELLER_TERMS_URL,
    key: TERMS_ACCEPTANCE_KEY,
    historyKey: TERMS_HISTORY_KEY,
  },
  supply: {
    version: SUPPLY_TERMS_VERSION,
    url: SUPPLY_TERMS_URL,
    key: SUPPLY_TERMS_ACCEPTANCE_KEY,
    historyKey: SUPPLY_TERMS_HISTORY_KEY,
  },
}

/**
 * PURE — where a partner stands on one terms document. For the supply terms,
 * `applies` is whether JYT sends this partner work: a partner who never
 * makes or supplies for JYT is never asked.
 */
export function termsStatusFor(
  kind: TermsKind,
  metadata: any,
  applies = true
): TermsStatus & { kind: TermsKind; applies: boolean } {
  const doc = TERMS_DOCS[kind]
  const a = (metadata as any)?.[doc.key] as Partial<TermsAcceptance> | undefined
  const accepted_version = typeof a?.version === "string" ? a.version : null
  return {
    kind,
    applies,
    current_version: doc.version,
    url: doc.url,
    accepted_version,
    accepted_at: typeof a?.accepted_at === "string" ? a.accepted_at : null,
    needs_acceptance: applies && accepted_version !== doc.version,
  }
}

/** PURE — [withTermsAccepted] for either document, each with its own history. */
export function withTermsAcceptedFor(
  kind: TermsKind,
  metadata: any,
  acceptance: TermsAcceptance
): Record<string, unknown> {
  const doc = TERMS_DOCS[kind]
  const meta = { ...((metadata as any) || {}) }
  const prev = meta[doc.key]
  const history = Array.isArray(meta[doc.historyKey]) ? [...meta[doc.historyKey]] : []
  if (prev && typeof prev === "object") history.push(prev)
  meta[doc.key] = { ...acceptance, url: doc.url }
  if (history.length) meta[doc.historyKey] = history
  return meta
}

/**
 * Does JYT send this partner work? True when any inventory order is linked to
 * them or any production run is assigned to them (as partner or sub-partner).
 * Read-only; on a read error it answers false so the portal is never blocked.
 */
export async function partnerMakesForJyt(scope: any, partnerId: string): Promise<boolean> {
  try {
    const runs: any = scope.resolve("production_runs")
    for (const filter of [{ partner_id: partnerId }, { sub_partner_id: partnerId }]) {
      const [, count] = await runs.listAndCountProductionRuns(filter, { take: 1, select: ["id"] })
      if (count > 0) return true
    }
    const query: any = scope.resolve("query")
    const { data } = await query.graph({
      entity: "partners",
      fields: ["id", "inventory_orders.id"],
      filters: { id: partnerId },
    })
    return (data?.[0]?.inventory_orders?.length ?? 0) > 0
  } catch {
    return false
  }
}
