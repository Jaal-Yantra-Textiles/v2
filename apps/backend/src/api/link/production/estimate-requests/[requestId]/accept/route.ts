/** POST /link/production/estimate-requests/:requestId/accept — take one maker's estimate; repeat-safe. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../../../lib/jyt-link"
import { answerLink, linkAcceptEstimate } from "../../../../../../lib/jyt-link-production"
import type { LinkProductionAcceptBody } from "../../../validators"

export const POST = async (req: MedusaRequest<LinkProductionAcceptBody>, res: MedusaResponse) => {
  await answerLink(
    res,
    () => linkAcceptEstimate(req.scope, linkCaller(req), req.params.requestId, req.validatedBody as any),
    (o) => (o.replayed ? 200 : 201)
  )
}
