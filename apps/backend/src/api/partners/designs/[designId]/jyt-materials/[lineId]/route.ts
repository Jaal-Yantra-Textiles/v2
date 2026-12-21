/**
 * @route DELETE /partners/designs/:designId/jyt-materials/:lineId — take a JYT material back (#2990)
 * @scope partner (the design's owner)
 *
 * Only before any of the fabric is cut. An unpaid line is withdrawn and its
 * bill cancelled; a paid line becomes a credit on its bill (never an automatic
 * refund). The stock goes back to JYT.
 *
 * Success: 200 -> { withdrawn, materials }
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { withdrawMaterialLine } from "../../../../../../lib/jyt-materials"
import { ORDER_INVENTORY_MODULE } from "../../../../../../modules/inventory_orders"
import { assertPartnerOwnsDesign } from "../../../helpers"
import { readDesignJytMaterials } from "../lib"

export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { designId, lineId } = req.params
  const { partner } = await assertPartnerOwnsDesign(req, designId)
  const svc: any = req.scope.resolve(ORDER_INVENTORY_MODULE)
  const [line] = await svc.listPurchaseBillMaterials({ id: lineId, design_id: designId, producer_partner_id: partner.id }, { take: 1 })
  if (!line) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Material not found on this design")

  const withdrawn = await withdrawMaterialLine(req.scope, { line_id: lineId, by: partner.id })
  const materials = await readDesignJytMaterials(req.scope, partner.id, designId)
  res.json({ withdrawn, materials })
}
