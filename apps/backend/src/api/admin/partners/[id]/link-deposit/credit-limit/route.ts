/** POST /admin/partners/:id/link-deposit/credit-limit — #3062: how far below zero this partner's deposit may go. */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { containerMakerOrderDeps, setCreditLimit } from "../../../../../../lib/jyt-link-maker-orders"
import { requirePartner } from "../../../../../../lib/require-partner"
import type { AdminLinkCreditLimitBody } from "../validators"

export const POST = async (req: AuthenticatedMedusaRequest<AdminLinkCreditLimitBody>, res: MedusaResponse) => {
  await requirePartner(req.scope, String(req.params.id))
  res.json(
    await setCreditLimit(containerMakerOrderDeps(req.scope), String(req.params.id), req.validatedBody as AdminLinkCreditLimitBody)
  )
}
