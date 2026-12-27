/** POST /link/production/estimate-requests/:requestId/withdraw — take back an accepted, unpaid estimate. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../../../lib/jyt-link"
import { linkWithdrawAcceptance } from "../../../../../../lib/jyt-link-production"

export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  res.json(await linkWithdrawAcceptance(req.scope, linkCaller(req), req.params.requestId))
}
