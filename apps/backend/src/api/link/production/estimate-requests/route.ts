/** POST /link/production/estimate-requests — ask 1..5 makers to price a design (one stage), once per reference_id. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../lib/jyt-link"
import { answerLink, linkSendEstimateRequest } from "../../../../lib/jyt-link-production"
import type { LinkProductionEstimateRequestBody } from "../validators"

export const POST = async (req: MedusaRequest<LinkProductionEstimateRequestBody>, res: MedusaResponse) => {
  await answerLink(res, () => linkSendEstimateRequest(req.scope, linkCaller(req), req.validatedBody as any), (o) => (o.replayed ? 200 : 201))
}
