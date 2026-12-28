/** POST /link/production/runs/:runId/transfers/:transferId/receive — the pieces reached the partner; a repeat returns the first receipt. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../../../../../lib/jyt-link"
import { answerLink, linkReceiveTransfer } from "../../../../../../../../lib/jyt-link-production"
import type { LinkProductionReceiveBody } from "../../../../../validators"

export const POST = async (req: MedusaRequest<LinkProductionReceiveBody>, res: MedusaResponse) => {
  await answerLink(res, () =>
    linkReceiveTransfer(req.scope, linkCaller(req), req.params.runId, req.params.transferId, req.validatedBody as any)
  )
}
