import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { buildBriefView } from "../../../../../../../modules/partner-quote/lib/brief-view"
import { addQuoteBriefChoiceWorkflow } from "../../../../../../../workflows/partner-quote/add-quote-brief-choice"
import type { AdminAddQuoteBriefChoiceReqType } from "../../../../validators"

/**
 * Add a partner (with an optional rate, samples and note) to one step of a
 * brief the buyer may already have. The link and her answers stay; this sends
 * her nothing.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const { result } = await addQuoteBriefChoiceWorkflow(req.scope).run({
    input: {
      ...(req.validatedBody as AdminAddQuoteBriefChoiceReqType),
      brief_id: req.params.id,
      step_id: req.params.stepId,
    },
  })
  res.status(201).json({
    choice_id: result.id,
    brief: await buildBriefView(req.scope, req.params.id, { audience: "admin" }),
  })
}
