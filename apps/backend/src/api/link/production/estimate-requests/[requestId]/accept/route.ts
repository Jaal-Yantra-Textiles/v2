/** POST /link/production/estimate-requests/:requestId/accept — take one maker's estimate; repeat-safe. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../../../lib/jyt-link"
import { linkAcceptEstimate } from "../../../../../../lib/jyt-link-production"
import type { LinkProductionAcceptBody } from "../../../validators"

export const POST = async (req: MedusaRequest<LinkProductionAcceptBody>, res: MedusaResponse) => {
  const out = await linkAcceptEstimate(req.scope, linkCaller(req), req.params.requestId, req.validatedBody as any)
  res.status(out.replayed ? 200 : 201).json(out)
}
