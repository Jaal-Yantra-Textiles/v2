import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { buildBriefView } from "../../../../../../modules/partner-quote/lib/brief-view"
import { updateQuoteBriefStepWorkflow } from "../../../../../../workflows/partner-quote/update-quote-brief-step"
import type { AdminUpdateQuoteBriefStepReqType } from "../../../validators"

/**
 * Change one step of a brief (wording, days, the fibre inside its price).
 * The buyer sees it on her next view; this sends her nothing.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  await updateQuoteBriefStepWorkflow(req.scope).run({
    input: {
      ...(req.validatedBody as AdminUpdateQuoteBriefStepReqType),
      brief_id: req.params.id,
      step_id: req.params.stepId,
    },
  })
  res.json({ brief: await buildBriefView(req.scope, req.params.id, { audience: "admin" }) })
}
