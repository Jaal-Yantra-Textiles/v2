/**
 * API: /admin/raw-material-groups/:id/colors  (#817 S3)
 *
 * POST — add a color (a per-color raw_material) to the group: creates an
 *        inventory_item, creates the raw_material with `group_id` set, links
 *        them, and generates a SKU (reusing createRawMaterialWorkflow). Shared
 *        specs (composition / unit_of_measure / material_type) default from the
 *        group when omitted.
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { addGroupColor } from "../../../../../workflows/raw-materials/add-group-color"
import { AddGroupColor } from "../../validators"
import { refetchRawMaterialGroup } from "../../helpers"

export const POST = async (
  req: MedusaRequest<AddGroupColor>,
  res: MedusaResponse
) => {
  const { id: groupId } = req.params
  const body = req.validatedBody
  await addGroupColor(req.scope, groupId, body as any)

  const raw_material_group = await refetchRawMaterialGroup(groupId, req.scope)
  res.status(201).json({ raw_material_group })
}
