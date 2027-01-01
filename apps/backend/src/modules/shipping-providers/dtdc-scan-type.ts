import type { TrackingResult } from "./provider-interface"

/**
 * PURE: a DTDC retail tracking scan → our coarse `scan_type`.
 *
 * The published DTDC plugin's own mapper reads any text containing "pick" as
 * `picked_up` and any containing "delivered" as `delivered`. So "Pickup
 * Awaited" and "Not Picked" (Kamala #5024, AWB 7D138870718, Not Picked every day
 * 23–26 Dec) showed as picked up, and a failed attempt ("Not Delivered",
 * "Undelivered") as delivered. Pre-pickup and failure wording is matched
 * FIRST here, before the words it contains.
 */
export function dtdcEventScanType(code?: string | null, text?: string | null): string {
  const c = String(code || "").trim().toUpperCase()
  const t = String(text || "").trim().toLowerCase()

  if (/\brto\b|return/.test(t) || c === "RTO" || c === "RT") return "rto"
  // Still at the sender: nothing has been collected.
  if (/\bnot\s+picked\b|pick-?up\s+(awaited|requested|scheduled|rescheduled|failed|cancel)|pick-?up\s+not\b/.test(t)) {
    return "pickup_scheduled"
  }
  // A delivery attempt that failed is not a delivery.
  if (/undeliver|not\s+delivered|non[\s-]?deliver|delivery\s+(failed|attempted|not)|attempted/.test(t)) {
    return "in_transit"
  }
  if (c === "DLD" || c === "DD" || /\bdelivered\b/.test(t)) return "delivered"
  if (/booked|manifest|softdata/.test(t)) return "created"
  if (/out\s+for\s+delivery/.test(t)) return "shipped"
  if (/\bpicked\s+up\b|\bpicked\b/.test(t)) return "picked_up"
  return "in_transit"
}

/** Re-label every event of a DTDC retail tracking result. The status text is kept as DTDC wrote it. */
export function relabelDtdcTracking(tracking: TrackingResult): TrackingResult {
  const details: any[] = (tracking as any)?.raw?.trackDetails ?? []
  const events = (tracking.events || []).map((e: any, i: number) => {
    // Events are sorted newest first after mapping, so match by text/time, not index.
    const src = details.find(
      (d) =>
        String(d?.strAction ?? "") === String(e?.status ?? "") &&
        `${d?.strActionDate ?? ""} ${d?.strActionTime ?? ""}`.trim() === String(e?.timestamp ?? "")
    )
    return { ...e, scan_type: dtdcEventScanType(src?.strCode, e?.status) }
  })
  return { ...tracking, events }
}
