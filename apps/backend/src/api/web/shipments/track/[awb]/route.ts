import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import {
  getPublicTracking,
  PUBLIC_TRACKING_NOT_FOUND,
  trackingKeyAccepted,
  type PublicTrackingResponse,
} from "../../../../../lib/public-tracking"

/**
 * GET /web/shipments/track/:awb — public, unauthenticated shipment tracking
 * for our own tracking page (cicilabel.com/track/<awb>, track.cicilabel.com).
 *
 * Returns only public-safe fields (carrier, AWB, status, ETA, scan timeline);
 * see lib/public-tracking.ts for the allowlist. Rate-limited per IP in
 * middlewares.ts.
 *
 * 🔑 Every miss is the SAME 404 — malformed AWB, unknown AWB, or a lookup that
 * threw — so the endpoint cannot be used to learn which waybills exist or why
 * one didn't resolve.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("X-Robots-Tag", "noindex")
  if (!trackingKeyAccepted(process.env.PUBLIC_TRACKING_KEY, req.headers["x-tracking-key"])) {
    res.status(404).json(PUBLIC_TRACKING_NOT_FOUND)
    return
  }

  let body: PublicTrackingResponse | null = null
  try {
    body = await getPublicTracking(req.scope, req.params.awb)
  } catch (e: any) {
    const logger: any = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
    logger?.warn?.(`[public-track] lookup failed: ${e?.message || e}`)
    body = null
  }

  if (!body) {
    res.status(404).json(PUBLIC_TRACKING_NOT_FOUND)
    return
  }
  res.json({ tracking: body })
}
