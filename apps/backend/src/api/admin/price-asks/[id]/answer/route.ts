import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { answerAsk } from "../../../../../lib/price-asks/staff"
import type { AdminAnswerPriceAskReqType } from "../../validators"

/** POST /admin/price-asks/:id/answer — a no, or "we changed your quote" after an adjustment. The buyer is emailed. */
export const POST = async (req: AuthenticatedMedusaRequest<AdminAnswerPriceAskReqType>, res: MedusaResponse) => {
  res.json(
    await answerAsk(req.scope, req.params.id, { ...req.validatedBody, actor: req.auth_context?.actor_id ?? null })
  )
}
