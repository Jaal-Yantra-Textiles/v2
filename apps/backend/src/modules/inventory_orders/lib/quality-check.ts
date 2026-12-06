/**
 * #2732 S1c — what our quality check allows a supplier to bill. PURE.
 *
 * Only a PRODUCER's purchase (`buyer_partner_id` set) is gated. For those the
 * producer paid US, and the founder's rule is that the supplier is paid only
 * after the goods arrive AND pass our check. Our own orders are untouched.
 */

export type QualityCheckLike = {
  result: "passed" | "failed" | string
  outcome?: "replace" | "partial_credit" | string | null
  credit_amount?: number | string | null
  created_at?: string | Date | null
}

export type QualityGate =
  | { gated: false }
  | {
      gated: true
      /** The most the supplier may bill in total, given the latest check. */
      limit: number
      basis: "awaiting_quality_check" | "quality_passed" | "quality_partial_credit" | "quality_failed"
    }

const round = (v: number) => Math.round(v * 100) / 100

/** The newest check, or null. Ties (same instant) resolve to the later array entry. */
export function latestQualityCheck(checks: QualityCheckLike[] | null | undefined): QualityCheckLike | null {
  const rows = (checks ?? []).filter(Boolean)
  if (!rows.length) return null
  return rows.reduce((latest, c) => {
    const a = new Date(latest.created_at ?? 0).getTime()
    const b = new Date(c.created_at ?? 0).getTime()
    return b >= a ? c : latest
  })
}

export function qualityGate(
  order: { buyer_partner_id?: string | null; quality_checks?: QualityCheckLike[] | null } | null | undefined,
  ceiling: number
): QualityGate {
  if (!order?.buyer_partner_id) return { gated: false }
  const latest = latestQualityCheck(order.quality_checks)
  if (!latest) return { gated: true, limit: 0, basis: "awaiting_quality_check" }
  if (latest.result === "passed") return { gated: true, limit: round(ceiling), basis: "quality_passed" }
  if (latest.outcome === "partial_credit") {
    const credit = Math.abs(Number(latest.credit_amount) || 0)
    return { gated: true, limit: round(Math.max(0, ceiling - credit)), basis: "quality_partial_credit" }
  }
  // Failed and sent back (or failed with no usable outcome): nothing is owed.
  return { gated: true, limit: 0, basis: "quality_failed" }
}
