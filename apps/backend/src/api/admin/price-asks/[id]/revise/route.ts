import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { reviseQuote } from "../../../../../lib/price-asks/staff"
import type { AdminRevisePriceAskReqType } from "../../validators"

/** POST /admin/price-asks/:id/revise — send the buyer a new quote at JYT's prices. */
export const POST = async (req: AuthenticatedMedusaRequest<AdminRevisePriceAskReqType>, res: MedusaResponse) => {
  const b = req.validatedBody
  res.json({
    revision: await reviseQuote(req.scope, req.params.id, {
      lines: b.lines,
      ttl_days: b.ttl_days ?? null,
      note: b.note,
      preview: b.preview === true,
      actor: req.auth_context?.actor_id ?? null,
    }),
  })
}
