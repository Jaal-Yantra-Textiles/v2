/**
 * POST /partners/jyt-balance/topup — #3062: start a PayU payment that adds to
 * the signed-in partner's balance. Answers the PayU form fields; the browser
 * posts them to `payment_url`. Nothing is credited here: only PayU's own
 * confirmation credits the balance.
 */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { partnerTopupRequest } from "../../../../lib/jyt-balance"
import { DEPOSIT_TOPUP_PURPOSE } from "../../../../lib/jyt-link-maker-orders"
import { containerLinkPayuDeps, linkPayuSession } from "../../../../lib/jyt-link-payu"
import { getPartnerFromAuthContext } from "../../helpers"
import type { PartnerBalanceTopupBody } from "../validators"

export const POST = async (req: AuthenticatedMedusaRequest<PartnerBalanceTopupBody>, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  const { amount } = req.validatedBody as PartnerBalanceTopupBody
  // One pending row and nothing to undo: a plain call, not a workflow.
  const { caller, session } = partnerTopupRequest(partner, amount)
  const { payment_url, merchant: _merchant, ...payment_data } = await linkPayuSession(
    containerLinkPayuDeps(req.scope),
    caller,
    session,
    { purpose: DEPOSIT_TOPUP_PURPOSE }
  )
  res.json({ payment_url, payment_provider: "payu", payment_data })
}
