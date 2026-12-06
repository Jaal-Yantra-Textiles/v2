/**
 * @route POST /partners/designs/:designId/materials
 *
 * A partner adds a material to the bill of materials of a design THEY OWN —
 * either one from the catalog (`inventory_item_id`) or a new local material
 * from their own shelf (`material`). For a run assigned to them on someone
 * else's design, use `POST /partners/production-runs/:id/materials`.
 *
 * A local material's price is recorded as pending and does not move the
 * design cost until an admin approves it (lib/partner-local-materials.ts).
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework"

import {
  addToDesignBom,
  assertPartnerMayUseItem,
  createPartnerLocalMaterial,
} from "../../../../../lib/partner-local-materials"
import { listDesignInventoryWorkflow } from "../../../../../workflows/designs/inventory/list-design-inventory"
import { resolvePartnerHomeLocation } from "../../../lib/partner-home-location"
import type { PartnerAttachMaterialReq } from "../../../inventory-items/raw-materials/validators"
import { assertPartnerOwnsDesign } from "../../helpers"

export async function POST(
  req: AuthenticatedMedusaRequest<PartnerAttachMaterialReq> & {
    params: { designId: string }
  },
  res: MedusaResponse
) {
  const { designId } = req.params
  const { partner } = await assertPartnerOwnsDesign(req, designId)
  const { location_id } = await resolvePartnerHomeLocation(req.auth_context, req.scope)
  const body = req.validatedBody

  let inventoryItemId = body.inventory_item_id
  let created = false
  if (body.material) {
    const made = await createPartnerLocalMaterial(req.scope, {
      partner_id: partner.id,
      location_id,
      material: body.material,
    })
    inventoryItemId = made.inventory_item_id
    created = true
  } else {
    await assertPartnerMayUseItem(req.scope, inventoryItemId!, partner.id)
  }

  const { added } = await addToDesignBom(req.scope, {
    design_id: designId,
    inventory_item_id: inventoryItemId!,
    planned_quantity: body.planned_quantity,
    location_id,
    metadata: {
      added_by_partner_id: partner.id,
      ...(body.note ? { note: body.note } : {}),
    },
  })

  const { result } = await listDesignInventoryWorkflow(req.scope).run({
    input: { design_id: designId },
  })
  res.status(201).json({
    inventory_item_id: inventoryItemId,
    material_created: created,
    added_to_design: added,
    ...(result as any),
  })
}
