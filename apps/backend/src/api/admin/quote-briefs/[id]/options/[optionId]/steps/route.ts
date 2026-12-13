import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { buildBriefView } from "../../../../../../../modules/partner-quote/lib/brief-view"
import { addQuoteBriefStepWorkflow } from "../../../../../../../workflows/partner-quote/add-quote-brief-step"
import type { AdminAddQuoteBriefStepReqType } from "../../../../validators"

/**
 * Add a step (an optional extra such as "Your colour", or a missing process)
 * to one option of a brief the buyer may already have. The link and her
 * answers stay; this sends her nothing.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const { result } = await addQuoteBriefStepWorkflow(req.scope).run({
    input: {
      ...(req.validatedBody as AdminAddQuoteBriefStepReqType),
      brief_id: req.params.id,
      option_id: req.params.optionId,
    },
  })
  res.status(201).json({
    step_id: result.id,
    brief: await buildBriefView(req.scope, req.params.id, { audience: "admin" }),
  })
}
