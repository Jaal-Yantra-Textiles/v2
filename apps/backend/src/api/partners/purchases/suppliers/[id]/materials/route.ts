/**
 * @route GET /partners/purchases/suppliers/:id/materials — what a supplier stocks (#2732)
 * @scope partner (producer plan only)
 *
 * The inventory items with a level at the supplier's warehouse — the same set
 * `POST /partners/purchases` accepts. Names, units and colour only: a
 * supplier's stock quantities are their business, not the buyer's.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { PLAN_FEATURE_PRODUCER, partnerHasPlanFeature } from "../../../../../../lib/partner-plan-features"
import { getPartnerFromAuthContext } from "../../../../helpers"
import { listSupplierMaterials } from "../../../lib/suppliers"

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

  const supplierId = req.params.id
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: sup } = await query.graph({
    entity: "partners",
    fields: ["id", "status"],
    filters: { id: supplierId },
  })
  if (!sup?.[0] || sup[0].status !== "active" || supplierId === partner.id) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Supplier not found")
  }

  const materials = await listSupplierMaterials(req.scope, supplierId)
  res.json({ materials })
}
