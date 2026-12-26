/** GET /partners/jyt-balance — #3062: the signed-in partner's prepaid balance with JYT, its movements and what is waiting on it. */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { containerBalanceDeps, partnerBalance } from "../../../lib/jyt-balance"
import { getPartnerFromAuthContext } from "../helpers"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  res.json(await partnerBalance(containerBalanceDeps(req.scope).ledger, partner.id))
}
