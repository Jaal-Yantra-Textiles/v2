/** POST /link/shipping/rates — #343: courier quotes from the partner's own ship-from. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../lib/jyt-link"
import { containerLinkShippingDeps, linkRates } from "../../../../lib/jyt-link-shipping"
import type { LinkRatesBody } from "../validators"

export const POST = async (req: MedusaRequest<LinkRatesBody>, res: MedusaResponse) => {
  const out = await linkRates(containerLinkShippingDeps(req.scope), linkCaller(req), req.validatedBody)
  res.json(out)
}
