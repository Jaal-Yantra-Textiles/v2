/**
 * Pure helpers for our public shipment-tracking page (`/track/<awb>`, also
 * served on `track.cicilabel.com`). The data comes from the backend's
 * GET /web/shipments/track/:awb; nothing here touches the network so the
 * routing and stepper rules are unit-testable.
 */

export type PublicTrackingStatus =
  | "booked"
  | "picked_up"
  | "in_transit"
  | "out_for_delivery"
  | "delivered"
  | "rto"
  | "cancelled"

export type PublicTrackingEvent = {
  time: string | null
  time_text: string | null
  status: string
  location: string | null
}

export type PublicTracking = {
  carrier: string
  carrier_name: string
  awb: string
  status: PublicTrackingStatus
  status_label: string
  carrier_status: string | null
  estimated_delivery: string | null
  live: boolean
  checked_at: string | null
  events: PublicTrackingEvent[]
}

const AWB_RE = /^[A-Za-z0-9]{6,30}$/

/** Trimmed AWB when it is plausible (matches the backend's rule), else null. */
export function normalizeAwbInput(input: unknown): string | null {
  const awb = String(input ?? "").replace(/\s+/g, "").trim()
  return AWB_RE.test(awb) ? awb : null
}

export const TRACKING_STEPS: { key: PublicTrackingStatus; label: string }[] = [
  { key: "booked", label: "Booked" },
  { key: "picked_up", label: "Picked up" },
  { key: "in_transit", label: "In transit" },
  { key: "out_for_delivery", label: "Out for delivery" },
  { key: "delivered", label: "Delivered" },
]

/**
 * How far along the stepper to fill: the index of the current step, or -1 for
 * states that sit off the happy path (returning to sender, cancelled), which
 * the page shows as a banner instead of a misleading half-filled bar.
 */
export function stepIndexFor(status: PublicTrackingStatus | string): number {
  return TRACKING_STEPS.findIndex((s) => s.key === status)
}

export function isOffPathStatus(status: PublicTrackingStatus | string): boolean {
  return status === "rto" || status === "cancelled"
}

/** "28 Nov, 10:30 am" in India time; falls back to the carrier's own text. */
export function formatEventTime(
  e: Pick<PublicTrackingEvent, "time" | "time_text">,
  timeZone = "Asia/Kolkata"
): string {
  if (e.time) {
    const d = new Date(e.time)
    if (!Number.isNaN(d.getTime())) {
      return new Intl.DateTimeFormat("en-IN", {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
        timeZone,
      }).format(d)
    }
  }
  return e.time_text || ""
}

/** "Tue, 2 Dec" for an ETA (ISO), or the raw text when it isn't a date. */
export function formatEta(eta: string | null, timeZone = "Asia/Kolkata"): string | null {
  if (!eta) return null
  const d = new Date(eta)
  if (Number.isNaN(d.getTime())) return eta
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone,
  }).format(d)
}

export type TrackRouteDecision =
  | { action: "next" }
  | { action: "rewrite"; pathname: string }
  | { action: "redirect"; pathname: string }

/**
 * How the storefront proxy treats a request with respect to the tracking page.
 * Returns null when the request is none of its business (normal store routing
 * applies).
 *
 * - `/track` and `/track/*` on ANY host are served as-is — the page lives
 *   outside the `[countryCode]` segment, so it must not get the region
 *   redirect (`/track/X` → `/in/track/X` would 404).
 * - On a `track.` host (track.cicilabel.com) the store itself is not served:
 *   `/` shows the lookup form, a bare `/<awb>` goes to `/track/<awb>`, and
 *   anything else goes to `/track`.
 * - Files (anything with an extension) fall through so logos/favicons load.
 */
export function trackRouteFor(
  host: string | null | undefined,
  pathname: string
): TrackRouteDecision | null {
  if (pathname === "/track" || pathname.startsWith("/track/")) {
    return { action: "next" }
  }
  if (!isTrackHost(host)) return null

  const last = pathname.split("/").pop() || ""
  if (/\.\w{1,5}$/.test(last)) return null

  if (pathname === "/" || pathname === "") {
    return { action: "rewrite", pathname: "/track" }
  }
  const segments = pathname.split("/").filter(Boolean)
  if (segments.length === 1 && normalizeAwbInput(segments[0])) {
    return { action: "redirect", pathname: `/track/${segments[0]}` }
  }
  return { action: "redirect", pathname: "/track" }
}

export function isTrackHost(host: string | null | undefined): boolean {
  const h = String(host || "").toLowerCase().split(":")[0]
  return h.startsWith("track.")
}
