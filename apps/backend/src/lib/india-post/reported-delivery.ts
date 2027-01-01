/**
 * A delivery India Post pushed and its tracking has not confirmed. PURE.
 *
 * A push is not signed and does not say whether the parcel went back to its
 * sender, so it never moves the status. It is written on the parcel (the
 * shipment's `metadata`, or the fulfilment's `data`) under this key, so the
 * hourly lookup asks about it first and staff hear when a day has passed.
 */
export const REPORTED_DELIVERY_KEY = "india_post_reported_delivery"

export type ReportedDelivery = {
  /** When the first push reached us. A repeat push does not move it. */
  reported_at: string
  /** India Post's own time for the delivery scan, when it sent one. */
  scan_at: string | null
  /** When staff were told it is still unconfirmed. Once. */
  alerted_at: string | null
}

/** Staff hear about a reported delivery still unconfirmed after this long. */
export const UNCONFIRMED_ALERT_AFTER_MS = 24 * 60 * 60_000

export function reportedDelivery(blob: Record<string, any> | null | undefined): ReportedDelivery | null {
  const r = blob?.[REPORTED_DELIVERY_KEY]
  return r && typeof r === "object" && typeof r.reported_at === "string" && !Number.isNaN(Date.parse(r.reported_at))
    ? { reported_at: r.reported_at, scan_at: r.scan_at ?? null, alerted_at: r.alerted_at ?? null }
    : null
}

/** The blob with the report noted. The first report's time is kept. */
export function noteReportedDelivery(
  blob: Record<string, any> | null | undefined,
  at: string,
  scanAt: string | null
): Record<string, any> {
  if (reportedDelivery(blob)) return { ...(blob || {}) }
  return { ...(blob || {}), [REPORTED_DELIVERY_KEY]: { reported_at: at, scan_at: scanAt || null, alerted_at: null } }
}

/** Unconfirmed for a day, and nobody told yet. */
export function dueForUnconfirmedAlert(blob: Record<string, any> | null | undefined, now: number): boolean {
  const r = reportedDelivery(blob)
  return !!r && !r.alerted_at && now - Date.parse(r.reported_at) >= UNCONFIRMED_ALERT_AFTER_MS
}

/** PURE: the bell staff see. */
export function unconfirmedDeliveryNotice(awb: string, reportedAt: string, ids: Record<string, string>) {
  const day = new Date(reportedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })
  return {
    title: "India Post said delivered, still not confirmed",
    description:
      `India Post told us on ${day} that parcel ${awb} was delivered. Its tracking has not confirmed that in 24 hours, ` +
      `so the parcel still shows as on the way. Check the number with India Post and update the parcel by hand if it has arrived.`,
    metadata: {
      ...ids,
      awb,
      carrier: "india_post",
      reported_at: reportedAt,
      reason: "delivery_reported_not_confirmed",
      action_required: "Check the parcel with India Post",
      severity: "warning",
    },
  }
}
