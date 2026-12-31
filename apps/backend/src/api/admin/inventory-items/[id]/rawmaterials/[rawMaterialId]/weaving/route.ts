/**
 * @route GET|POST /admin/inventory-items/:id/rawmaterials/:rawMaterialId/weaving — how long this fabric takes to weave, and what its maker has ready
 *
 * Body: { days?: { min, max } | null, ready_quantity?: number | null }
 * Left out = unchanged; null = not known. Counted from the day JYT orders the fabric.
 * Success: 200 -> { weaving: { days, ready_quantity, updated_at } }
 */
import { AuthenticatedMedusaRequest, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { type MaterialWeavingInput, getMaterialWeaving, setMaterialWeaving } from "../../../../../../../lib/fabric-stock"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  res.json({ weaving: await getMaterialWeaving(req.scope, req.params.rawMaterialId) })
}

export const POST = async (req: AuthenticatedMedusaRequest<Partial<MaterialWeavingInput>>, res: MedusaResponse) => {
  res.json({
    weaving: await setMaterialWeaving(req.scope, req.params.rawMaterialId, req.validatedBody, req.auth_context?.actor_id ?? null),
  })
}
