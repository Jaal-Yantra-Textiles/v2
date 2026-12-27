/** POST /admin/partners/:id/link-deposit/credit-limit — #3062: how far below zero this partner's deposit may go. */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { setCreditLimitWorkflow } from "../../../../../../workflows/jyt-link/maker-orders"
import { requirePartner } from "../../../../../../lib/require-partner"
import type { AdminLinkCreditLimitBody } from "../validators"

export const POST = async (req: AuthenticatedMedusaRequest<AdminLinkCreditLimitBody>, res: MedusaResponse) => {
  await requirePartner(req.scope, String(req.params.id))
  const body = req.validatedBody as AdminLinkCreditLimitBody
  const { result } = await setCreditLimitWorkflow(req.scope).run({
    input: { partner_id: String(req.params.id), credit_limit: body.credit_limit, note: body.note ?? null, house: body.house },
  })
  res.json(result)
}
