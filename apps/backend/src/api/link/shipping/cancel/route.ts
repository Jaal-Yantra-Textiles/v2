/** POST /link/shipping/cancel — #343: cancel one of THIS partner's link bookings. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../lib/jyt-link"
import { containerLinkShippingDeps, linkCancel } from "../../../../lib/jyt-link-shipping"
import type { LinkCancelBody } from "../validators"

export const POST = async (req: MedusaRequest<LinkCancelBody>, res: MedusaResponse) => {
  const out = await linkCancel(containerLinkShippingDeps(req.scope), linkCaller(req), req.validatedBody.awb)
  res.json(out)
}
