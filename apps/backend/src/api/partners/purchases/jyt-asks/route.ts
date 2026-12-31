/**
 * @route GET  /partners/purchases/jyt-asks — what this producer asked JYT for, and the answers
 * @route POST /partners/purchases/jyt-asks — ask JYT for fabric it cannot give right now
 * @scope partner (producer plan, INR)
 *
 * Holds no stock and bills nothing.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { listJytAskMaterials, listJytMaterials } from "../../../../lib/jyt-materials"
import { createMaterialAsk, toMaterialAskView } from "../../../../lib/material-asks"
import { PLAN_FEATURE_PRODUCER, partnerHasPlanFeature } from "../../../../lib/partner-plan-features"
import { ORDER_INVENTORY_MODULE } from "../../../../modules/inventory_orders"
import { JYT_MATERIAL_CURRENCY, NOT_INR_MESSAGE, producerCurrency } from "../../../../modules/inventory_orders/lib/jyt-material"
import { assertPartnerOwnsDesign } from "../../designs/helpers"
import { getPartnerFromAuthContext } from "../../helpers"
import type { PartnerCreateMaterialAskReq } from "./validators"

const partnerOf = async (req: AuthenticatedMedusaRequest<any>) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  return partner
}

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await partnerOf(req)
  const design_id = typeof req.query?.design_id === "string" && req.query.design_id ? req.query.design_id : undefined
  const rows: any[] = await (req.scope.resolve(ORDER_INVENTORY_MODULE) as any).listMaterialAsks(
    { partner_id: partner.id, ...(design_id ? { design_id } : {}) },
    { take: 200, order: { created_at: "DESC" } }
  )
  res.json({ asks: rows.map(toMaterialAskView), count: rows.length })
}

export const POST = async (req: AuthenticatedMedusaRequest<PartnerCreateMaterialAskReq>, res: MedusaResponse) => {
  const partner = await partnerOf(req)
  if (!(await partnerHasPlanFeature(req.scope, partner.id, PLAN_FEATURE_PRODUCER))) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Buying materials from JYT is part of the producer plan.")
  }
  if (producerCurrency(partner) !== JYT_MATERIAL_CURRENCY) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NOT_INR_MESSAGE)

  const body = req.validatedBody
  const design = body.design_id ? (await assertPartnerOwnsDesign(req, body.design_id)).design : null
  let material: { id: string; title: string; unit: string | null } | null = null
  if (body.inventory_item_id) {
    const offered = await listJytMaterials(req.scope, partner.id)
    if (offered.some((m) => m.id === body.inventory_item_id)) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "JYT has this fabric. You can take it now.")
    }
    material = (await listJytAskMaterials(req.scope, offered)).find((m) => m.id === body.inventory_item_id) ?? null
    if (!material) throw new MedusaError(MedusaError.Types.NOT_FOUND, "This fabric is not on JYT's list. Describe it instead.")
  }
  const ask = await createMaterialAsk(req.scope, {
    partner,
    design: design ? { id: design.id, name: design.name } : null,
    material,
    fabric: body.fabric,
    quantity: body.quantity,
    needed_by: body.needed_by,
    note: body.note,
  })
  res.status(201).json({ ask })
}
