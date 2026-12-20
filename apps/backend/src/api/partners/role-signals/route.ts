import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { readPartnerRoleSignals } from "../../../lib/partner-role-signals"
import { getPartnerFromAuthContext } from "../helpers"

/**
 * GET /partners/role-signals (#2942) — what this partner does (producer,
 * maker, own store, drop-ship maker, design work), read from its records.
 * The portal and the apps decide every contextual screen from this.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner not found")
  const signals = await readPartnerRoleSignals(req.scope, partner as any)
  res.json({ signals })
}
