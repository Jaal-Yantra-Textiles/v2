/** POST /link/network — #3090: a dedicated store reports its JYT network switches. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../lib/jyt-link"
import { recordNetworkStatus } from "../../../lib/jyt-link-network"
import type { LinkNetworkStatusBody } from "./validators"

export const POST = async (req: MedusaRequest<LinkNetworkStatusBody>, res: MedusaResponse) => {
  res.json(await recordNetworkStatus(req.scope, linkCaller(req).partner_id, req.validatedBody as LinkNetworkStatusBody))
}
