import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { makeBriefQuoteDraft } from "../../../../../lib/quotes/brief-quote"
import type { AdminMakeBriefQuoteReqType } from "../../validators"

/** #2608: fill a draft quote from what the buyer sent. Tells nobody; `refill` takes the buyer's latest answers again. */
export const POST = async (req: AuthenticatedMedusaRequest<AdminMakeBriefQuoteReqType>, res: MedusaResponse) => {
  const out = await makeBriefQuoteDraft(req.scope, {
    brief_id: req.params.id,
    actor: req.auth_context?.actor_id ?? null,
    refill: req.validatedBody.refill,
  })
  res.status(out.created ? 201 : 200).json(out)
}
