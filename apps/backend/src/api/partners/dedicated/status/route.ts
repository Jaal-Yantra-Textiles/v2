/**
 * GET /partners/dedicated/status — #343, the "Dedicated server" settings
 * section.
 *
 * Served BY THE PARTNER'S INSTANCE: the portal routes `/partners/dedicated/*`
 * there once it is signed in (partner-ui instance-routes.ts). It says, per
 * provider category, whether the partner's own account or JYT's default is in
 * use. Booleans and labels only; never a secret (see ./lib.ts).
 *
 * On JYT itself (profile `full`) it answers `{ dedicated: false }` for every
 * partner, with or without an instance: JYT is never anyone's dedicated server,
 * and the portal learns about an instance from GET /partners/me/instance.
 *
 * `dedicated` is not in NETWORK_PARTNER_ROUTES (lib/instance-profile.ts), so
 * the store-only profile's route guard lets it through.
 */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"

import { isStoreInstance } from "../../../../lib/instance-profile"
import { PARTNER_PAYMENT_CONFIG_MODULE } from "../../../../modules/partner-payment-config"
import { SOCIALS_MODULE } from "../../../../modules/socials"
import { getPartnerFromAuthContext } from "../../helpers"
import { dedicatedStatus } from "./lib"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  if (!isStoreInstance()) {
    return res.json({ dedicated: false })
  }

  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner not found")
  }

  res.json(
    await dedicatedStatus({
      partnerId: partner.id,
      socials: req.scope.resolve(SOCIALS_MODULE) as any,
      paymentConfigs: req.scope.resolve(PARTNER_PAYMENT_CONFIG_MODULE) as any,
      payments: req.scope.resolve(Modules.PAYMENT) as any,
    })
  )
}
