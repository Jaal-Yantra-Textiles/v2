/** GET /link/production/designs/:designId/estimate-requests — the instance's requests for its design, each maker's answer. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../../../lib/jyt-link"
import { linkListEstimateRequests } from "../../../../../../lib/jyt-link-production"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  res.json(await linkListEstimateRequests(req.scope, linkCaller(req), req.params.designId))
}
