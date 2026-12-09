"use server"

import { headers } from "next/headers"

import { getPublicTracking, type TrackingLookup } from "@lib/data/public-tracking"
import { verifyTurnstile } from "@lib/turnstile"
import { normalizeAwbInput } from "@lib/util/public-tracking"

export type GatedLookup = TrackingLookup | { kind: "challenge_failed" }

/**
 * The Turnstile-gated tracking lookup: the token is checked with Cloudflare
 * on the server before the backend is asked anything. A bot that skips the
 * widget gets no tracking data.
 */
export async function lookupTrackingAction(rawAwb: string, token: string): Promise<GatedLookup> {
  const awb = normalizeAwbInput(String(rawAwb || ""))
  if (!awb) return { kind: "not_found" }

  const h = await headers()
  const ip =
    (h.get("cf-connecting-ip") || "").trim() ||
    (h.get("x-forwarded-for") || "").split(",")[0]?.trim() ||
    null
  const check = await verifyTurnstile(token, ip)
  if (!check.ok) return { kind: "challenge_failed" }

  return getPublicTracking(awb)
}
