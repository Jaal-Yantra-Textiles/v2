/** POST /link/shipping/pickup — ask the courier to collect one of THIS partner's link parcels. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../lib/jyt-link"
import { containerLinkShippingDeps, linkPickup } from "../../../../lib/jyt-link-shipping"
import type { LinkPickupBody } from "../validators"

export const POST = async (req: MedusaRequest<LinkPickupBody>, res: MedusaResponse) => {
  res.json(await linkPickup(containerLinkShippingDeps(req.scope), linkCaller(req), req.validatedBody))
}
