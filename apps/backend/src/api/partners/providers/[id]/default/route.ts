import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { SOCIALS_MODULE } from "../../../../../modules/socials"
import { getPartnerFromAuthContext } from "../../../helpers"
import { makeDefaultPartnerProvider } from "../../lib"

/** POST /partners/providers/:id/default: use this account from now on. */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner not found")
  res.json({
    provider: await makeDefaultPartnerProvider(req.scope.resolve(SOCIALS_MODULE) as any, partner.id, req.params.id),
  })
}
