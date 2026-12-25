/** GET /link/shipping/track/:awb — #343: tracking for one of THIS partner's link bookings. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../../lib/jyt-link"
import { containerLinkShippingDeps, linkTrack } from "../../../../../lib/jyt-link-shipping"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const out = await linkTrack(containerLinkShippingDeps(req.scope), linkCaller(req), String(req.params.awb || ""))
  res.json(out)
}
