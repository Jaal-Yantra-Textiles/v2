import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { buildBriefView } from "../../../../../modules/partner-quote/lib/brief-view"
import { addQuoteBriefQuestionWorkflow } from "../../../../../workflows/partner-quote/add-quote-brief-question"
import type { AdminAddQuoteBriefQuestionReqType } from "../../validators"

/**
 * Add a question to an existing brief. The buyer sees it on her next view of
 * the same link; this sends her nothing.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const { result } = await addQuoteBriefQuestionWorkflow(req.scope).run({
    input: { ...(req.validatedBody as AdminAddQuoteBriefQuestionReqType), brief_id: req.params.id },
  })
  res.status(201).json({
    question_id: result.id,
    brief: await buildBriefView(req.scope, req.params.id, { audience: "admin" }),
  })
}
