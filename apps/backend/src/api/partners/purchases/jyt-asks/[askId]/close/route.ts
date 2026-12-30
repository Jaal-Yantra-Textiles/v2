/**
 * @route POST /partners/purchases/jyt-asks/:askId/close — the producer no longer needs an answer
 * @scope partner (their own question)
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { closeMaterialAsk } from "../../../../../../lib/material-asks"
import { getPartnerFromAuthContext } from "../../../../helpers"

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  res.json({ ask: await closeMaterialAsk(req.scope, { id: req.params.askId, by: "partner", partner_id: partner.id }) })
}
