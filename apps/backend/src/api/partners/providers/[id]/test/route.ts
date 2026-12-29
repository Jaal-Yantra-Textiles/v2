import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { ENCRYPTION_MODULE } from "../../../../../modules/encryption"
import { SOCIALS_MODULE } from "../../../../../modules/socials"
import { getPartnerFromAuthContext } from "../../../helpers"
import { checkPartnerProvider } from "../../lib"

/** POST /partners/providers/:id/test: check that the saved key works (a read: sends and books nothing). */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner not found")
  res.json(
    await checkPartnerProvider(
      req.scope.resolve(SOCIALS_MODULE) as any,
      req.scope.resolve(ENCRYPTION_MODULE) as any,
      partner.id,
      req.params.id
    )
  )
}
