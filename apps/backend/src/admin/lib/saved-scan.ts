/**
 * One line of a parcel's saved history (`tracking_events`). PURE.
 *
 * The courier's own word for the scan when we kept it (India Post: "Bag
 * closed"), else ours; the scan's own time, else when we heard; the office. A
 * delivery the courier pushed and has not confirmed says so, and is never
 * shown as a plain "delivered".
 */
export type SavedScan = {
  at?: string | null
  received_at?: string | null
  status?: string | null
  status_code?: number | string | null
  location?: string | null
  scan?: string | null
  unconfirmed?: boolean | null
}

export const savedScanLine = (ev: SavedScan | null | undefined): { word: string; when: string | null; place: string | null } => {
  const status = String(ev?.status ?? "")
  const scan = String(ev?.scan ?? "")
  const code = ev?.status_code != null && ev.status_code !== "" ? ` (${ev.status_code})` : ""
  const word = ev?.unconfirmed
    ? [scan, status].filter(Boolean).join(": ")
    : scan && scan.toLowerCase() !== status.toLowerCase()
      ? `${scan} (${status})`
      : (scan || status || "—") + code
  return { word, when: ev?.at || ev?.received_at || null, place: ev?.location ? String(ev.location) : null }
}
