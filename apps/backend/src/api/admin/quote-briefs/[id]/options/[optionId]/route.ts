import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { buildBriefView } from "../../../../../../modules/partner-quote/lib/brief-view"
import { editBriefOption } from "../../../../../../modules/partner-quote/lib/edit-brief-option"
import type { AdminUpdateQuoteBriefOptionReqType } from "../../../validators"

/**
 * Change one style of a brief: title, description, hidden or shown. The buyer
 * sees it on their next view; this sends them nothing.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  await editBriefOption(
    req.scope,
    req.params.id,
    req.params.optionId,
    req.validatedBody as AdminUpdateQuoteBriefOptionReqType
  )
  res.json({ brief: await buildBriefView(req.scope, req.params.id, { audience: "admin" }) })
}
