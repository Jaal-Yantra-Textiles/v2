import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { buildBriefView } from "../../../../../../modules/partner-quote/lib/brief-view"
import { editBriefPart } from "../../../../../../modules/partner-quote/lib/edit-brief-part"
import type { AdminUpdateQuoteBriefPartReqType } from "../../../validators"

/** Change one part: title, pieces, size, place, hidden or shown. Sends nothing. */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  await editBriefPart(req.scope, req.params.id, req.params.partId, req.validatedBody as AdminUpdateQuoteBriefPartReqType)
  res.json({ brief: await buildBriefView(req.scope, req.params.id, { audience: "admin" }) })
}
