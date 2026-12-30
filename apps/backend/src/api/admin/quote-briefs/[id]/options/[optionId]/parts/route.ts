import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { buildBriefView } from "../../../../../../../modules/partner-quote/lib/brief-view"
import { addBriefPart } from "../../../../../../../modules/partner-quote/lib/edit-brief-part"
import type { AdminAddQuoteBriefPartReqType } from "../../../../validators"

/** Add a part (a kind of piece with its own quantity) to one style. Sends nothing. */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const part = await addBriefPart(
    req.scope,
    req.params.id,
    req.params.optionId,
    req.validatedBody as AdminAddQuoteBriefPartReqType
  )
  res.status(201).json({ part_id: part.id, brief: await buildBriefView(req.scope, req.params.id, { audience: "admin" }) })
}
