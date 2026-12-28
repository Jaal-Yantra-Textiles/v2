import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { getPartnerFromAuthContext } from "../helpers"

/** The signed-in partner's id; never read from the body. */
export async function requirePartnerId(req: AuthenticatedMedusaRequest<any>): Promise<string> {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner?.id) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  }
  return String(partner.id)
}
