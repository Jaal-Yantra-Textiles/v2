/**
 * @route POST /partners/designs/:designId/jyt-materials/:lineId/maker — name the maker the fabric goes to (#2990)
 * @scope partner (the design's owner)
 *
 * The maker must have exactly one warehouse. If the fabric is paid for (or on
 * account) a transfer to that warehouse is started; the maker counts it in.
 * Changing a maker already named is refused: moving fabric between makers is
 * arranged by JYT, never done by itself. The maker must be one on a job of
 * this design, or an open maker (active, takes work from partners): paid
 * fabric is never sent to just any partner id.
 *
 * Success: 200 -> { transfer, materials }
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { assertMakerForDesignFabric, assignLineMaker } from "../../../../../../../lib/jyt-materials"
import { ORDER_INVENTORY_MODULE } from "../../../../../../../modules/inventory_orders"
import { assertPartnerOwnsDesign } from "../../../../helpers"
import { readDesignJytMaterials } from "../../lib"
import type { PartnerJytMaterialMakerReq } from "../../validators"

export const POST = async (req: AuthenticatedMedusaRequest<PartnerJytMaterialMakerReq>, res: MedusaResponse) => {
  const { designId, lineId } = req.params
  const { partner } = await assertPartnerOwnsDesign(req, designId)
  const svc: any = req.scope.resolve(ORDER_INVENTORY_MODULE)
  const [line] = await svc.listPurchaseBillMaterials({ id: lineId, design_id: designId, producer_partner_id: partner.id }, { take: 1 })
  if (!line) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Material not found on this design")

  await assertMakerForDesignFabric(req.scope, designId, req.validatedBody.maker_partner_id)
  const transfer = await assignLineMaker(req.scope, lineId, req.validatedBody.maker_partner_id)
  const materials = await readDesignJytMaterials(req.scope, partner.id, designId)
  res.json({ transfer, materials })
}
