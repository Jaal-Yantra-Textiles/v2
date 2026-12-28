import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { getPartnerFromAuthContext } from "../helpers"

/** The signed-in partner, or 401. */
export async function requirePartner(req: AuthenticatedMedusaRequest): Promise<any> {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner not found")
  return partner
}
