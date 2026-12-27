/** POST /link/production/jobs/:jobId/quality-check — the instance's verdict on the maker's work, once per reference_id. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../../../lib/jyt-link"
import { linkQualityCheck } from "../../../../../../lib/jyt-link-production"
import type { LinkProductionCheckBody } from "../../../validators"

export const POST = async (req: MedusaRequest<LinkProductionCheckBody>, res: MedusaResponse) => {
  const out = await linkQualityCheck(req.scope, linkCaller(req), req.params.jobId, req.validatedBody as any)
  res.status(out.replayed ? 200 : 201).json(out)
}
