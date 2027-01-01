/**
 * @route GET /partners/purchases/drop-options?design_id=: the places a new purchase can be dropped
 * @scope partner
 *
 * The caller's own warehouses, and (with `design_id`, one of their designs)
 * the makers on any stage of that design's plan.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { listDropMakers, listOwnWarehouses } from "../../../../lib/purchase-drop"
import { assertPartnerOwnsDesign } from "../../designs/helpers"
import { getPartnerFromAuthContext } from "../../helpers"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  }
  const raw = req.query?.design_id
  const designId = typeof raw === "string" && raw.length > 0 && raw.length <= 200 ? raw : null
  if (raw != null && !designId) throw new MedusaError(MedusaError.Types.INVALID_DATA, "design_id must be one design id.")
  if (designId) await assertPartnerOwnsDesign(req, designId)
  const [warehouses, makers] = await Promise.all([
    listOwnWarehouses(req.scope, partner.id),
    designId ? listDropMakers(req.scope, partner.id, designId) : Promise.resolve([]),
  ])
  res.json({ warehouses, makers })
}
