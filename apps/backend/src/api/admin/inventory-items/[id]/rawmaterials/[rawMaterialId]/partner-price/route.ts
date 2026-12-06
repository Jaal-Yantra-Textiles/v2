/**
 * @route POST /admin/inventory-items/:id/rawmaterials/:rawMaterialId/partner-price
 *
 * Decide on the price a partner gave for one of their LOCAL materials.
 *  - approve → `unit_cost` = the partner's price (or `unit_cost` sent here, to
 *    approve a corrected figure) and `cost_currency` = its currency. From this
 *    moment the material counts toward design cost.
 *  - reject  → `unit_cost` stays as it is; the price is kept for the record.
 *
 * Only a PENDING price can be decided. A decided one is changed like any other
 * material cost (PUT …/rawmaterials/:rawMaterialId), never re-decided here, so
 * a stale approval click can't silently overwrite a cost set since.
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import type { PartnerPrice } from "../../../../../../../lib/partner-local-materials"
import { RAW_MATERIAL_MODULE } from "../../../../../../../modules/raw_material"
import type RawMaterialService from "../../../../../../../modules/raw_material/service"
import type { AdminDecidePartnerPriceReq } from "../../validators"

export const POST = async (
  req: MedusaRequest<AdminDecidePartnerPriceReq> & {
    params: { id: string; rawMaterialId: string }
  },
  res: MedusaResponse
) => {
  const { rawMaterialId } = req.params
  const body = req.validatedBody
  const service: RawMaterialService = req.scope.resolve(RAW_MATERIAL_MODULE)

  const rm: any = await service.retrieveRawMaterial(rawMaterialId).catch(() => null)
  if (!rm) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Raw material ${rawMaterialId} not found`)
  }
  const price = rm.metadata?.partner_price as PartnerPrice | undefined
  if (!price) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "This material has no partner price to decide on"
    )
  }
  if (price.status !== "pending") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `The partner price was already ${price.status}. Change the cost with the raw material update instead.`
    )
  }

  const approve = body.decision === "approve"
  const approvedCost = body.unit_cost ?? price.amount
  const decided: PartnerPrice = {
    ...price,
    status: approve ? "approved" : "rejected",
    decided_at: new Date().toISOString(),
    ...(approve ? { approved_unit_cost: approvedCost } : {}),
    ...(body.note ? { decision_note: body.note } : {}),
  } as PartnerPrice

  await service.updateRawMaterials({
    id: rawMaterialId,
    ...(approve ? { unit_cost: approvedCost, cost_currency: price.currency } : {}),
    metadata: { ...(rm.metadata || {}), partner_price: decided },
  } as any)

  const raw_material = await service.retrieveRawMaterial(rawMaterialId)
  res.json({ raw_material, partner_price: decided })
}
