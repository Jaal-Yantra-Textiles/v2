/**
 * @route GET  /partners/designs/:designId/jyt-materials — JYT materials attached to this design (#2990)
 * @route POST /partners/designs/:designId/jyt-materials — attach one
 * @scope partner (the design's owner; producer plan)
 *
 * Attaching makes the design's material line, sets the stock aside and puts a
 * line on the producer's bill (cost, fee, GST apart). An ordinary producer
 * pays before the maker's job is sent; a trusted partner gets it on account.
 *
 * Success: 201 -> { material, materials }
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { attachJytMaterialWorkflow } from "../../../../../workflows/inventory_orders/attach-jyt-material"
import { fabricFreightTerms, producerPaysCourier } from "../../../../../lib/courier-terms"
import { assertPartnerOwnsDesign } from "../../helpers"
import { readDesignJytMaterials } from "./lib"
import type { PartnerAttachJytMaterialReq } from "./validators"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { partner } = await assertPartnerOwnsDesign(req, req.params.designId)
  const materials = await readDesignJytMaterials(req.scope, partner.id, req.params.designId)
  res.json({ materials, count: materials.length, freight: fabricFreightTerms(producerPaysCourier()) })
}

export const POST = async (req: AuthenticatedMedusaRequest<PartnerAttachJytMaterialReq>, res: MedusaResponse) => {
  const { partner } = await assertPartnerOwnsDesign(req, req.params.designId)
  const body = req.validatedBody
  const { result } = await attachJytMaterialWorkflow(req.scope).run({
    input: {
      producer_partner_id: partner.id,
      design_id: req.params.designId,
      inventory_item_id: body.inventory_item_id,
      quantity: body.quantity,
      per_piece_quantity: body.per_piece_quantity ?? null,
      location_id: body.location_id ?? null,
      earmark_id: body.earmark_id ?? null,
      maker_partner_id: body.maker_partner_id ?? null,
      terms: body.terms,
      sample_response_id: body.sample_response_id ?? null,
      freight_terms_shown: body.freight_terms_shown,
    },
  })
  const materials = await readDesignJytMaterials(req.scope, partner.id, req.params.designId)
  res.status(201).json({
    material: materials.find((m) => m.id === result.line_id) ?? null,
    materials,
  })
}
