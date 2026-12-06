/**
 * @route GET /partners/purchases/materials — every material a producer can buy (#2732)
 * @scope partner (producer plan only)
 *
 * Across all suppliers: photos, listed price per unit, composition and width,
 * and who sells it and where. The same rows `POST /partners/purchases`
 * accepts (one supplier per purchase). Stock quantities stay private.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { PLAN_FEATURE_PRODUCER, partnerHasPlanFeature } from "../../../../lib/partner-plan-features"
import { getPartnerFromAuthContext } from "../../helpers"
import { listSupplierCatalog } from "../lib/suppliers"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  }
  if (!(await partnerHasPlanFeature(req.scope, partner.id, PLAN_FEATURE_PRODUCER))) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Buying materials from other partners is part of the producer plan."
    )
  }

  const materials = await listSupplierCatalog(req.scope, [partner.id])
  res.json({ materials, count: materials.length })
}
