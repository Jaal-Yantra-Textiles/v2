/** POST /link/listings/withdraw — #3090: the seller stopped sharing; JYT removes every listing. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../lib/jyt-link"
import { withdrawListings } from "../../../../lib/jyt-link-listings"

export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  res.json(await withdrawListings(req.scope, linkCaller(req).partner_id))
}
