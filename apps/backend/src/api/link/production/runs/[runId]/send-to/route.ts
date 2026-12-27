/** GET|POST /link/production/runs/:runId/send-to — where the maker sends the finished pieces: one of the partner's own warehouses. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../../../lib/jyt-link"
import { linkGetSendTo, linkSetSendTo } from "../../../../../../lib/jyt-link-production"
import type { LinkProductionSendToBody } from "../../../validators"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  res.json(await linkGetSendTo(req.scope, linkCaller(req), req.params.runId))
}

export const POST = async (req: MedusaRequest<LinkProductionSendToBody>, res: MedusaResponse) => {
  res.json(await linkSetSendTo(req.scope, linkCaller(req), req.params.runId, req.validatedBody.location_id))
}
