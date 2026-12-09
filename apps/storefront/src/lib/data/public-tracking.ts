import "server-only"

import { headers } from "next/headers"

import type { PublicTracking } from "@lib/util/public-tracking"

export type TrackingLookup =
  | { kind: "found"; tracking: PublicTracking }
  | { kind: "not_found" }
  | { kind: "unavailable" }

/** Same precedence as lib/config.ts (#1720). */
function backendUrl(): string {
  return (
    process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL ||
    process.env.MEDUSA_BACKEND_URL ||
    "http://localhost:9000"
  ).replace(/\/+$/, "")
}

/**
 * GET /web/shipments/track/:awb. Public endpoint — no publishable key, no
 * customer cookie. The visitor's IP is forwarded so the backend's per-IP rate
 * limit applies to the visitor, not to every visitor behind this server.
 *
 * Revalidates after 60 s: the backend already caches the carrier's answer for
 * ten minutes, this only stops a burst of refreshes reaching the backend.
 */
export async function getPublicTracking(awb: string): Promise<TrackingLookup> {
  const h = await headers()
  const clientIp =
    (h.get("x-forwarded-for") || "").split(",")[0]?.trim() ||
    h.get("x-real-ip") ||
    ""

  try {
    const res = await fetch(
      `${backendUrl()}/web/shipments/track/${encodeURIComponent(awb)}`,
      {
        headers: {
          accept: "application/json",
          ...(clientIp ? { "x-forwarded-for": clientIp } : {}),
          // Shared with the backend: once set there, only this server (which
          // checks Turnstile first) can read tracking.
          ...(process.env.PUBLIC_TRACKING_KEY
            ? { "x-tracking-key": process.env.PUBLIC_TRACKING_KEY }
            : {}),
        },
        next: { revalidate: 60 },
        signal: AbortSignal.timeout(10_000),
      }
    )
    if (res.status === 404) return { kind: "not_found" }
    if (!res.ok) return { kind: "unavailable" }
    const json = (await res.json()) as { tracking?: PublicTracking }
    return json?.tracking
      ? { kind: "found", tracking: json.tracking }
      : { kind: "unavailable" }
  } catch {
    return { kind: "unavailable" }
  }
}
