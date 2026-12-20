import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { buildBriefView } from "../../../../../../modules/partner-quote/lib/brief-view"
import { updateQuoteBriefQuestionWorkflow } from "../../../../../../workflows/partner-quote/update-quote-brief-question"
import type { AdminUpdateQuoteBriefQuestionReqType } from "../../../validators"

/**
 * Reword one question of a brief (label, help, choices, required).
 * The buyer sees it on her next view; this sends her nothing.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  await updateQuoteBriefQuestionWorkflow(req.scope).run({
    input: {
      ...(req.validatedBody as AdminUpdateQuoteBriefQuestionReqType),
      brief_id: req.params.id,
      question_id: req.params.questionId,
    },
  })
  res.json({ brief: await buildBriefView(req.scope, req.params.id, { audience: "admin" }) })
}
