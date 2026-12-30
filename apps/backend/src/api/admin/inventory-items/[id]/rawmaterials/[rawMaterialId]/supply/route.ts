/**
 * GET  /admin/inventory-items/:id/rawmaterials/:rawMaterialId/supply
 * POST the same: who makes this material, and the price for whole packs.
 *
 * Changes nothing already sold, ordered or billed: those keep their own price.
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { readMaterialSupply, setMaterialSupply } from "../../../../../../../lib/material-supply"
import type { AdminSetMaterialSupplyReq } from "../../validators"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  res.json({ supply: await readMaterialSupply(req.scope, req.params.id, req.params.rawMaterialId) })
}

export const POST = async (req: MedusaRequest<AdminSetMaterialSupplyReq>, res: MedusaResponse) => {
  res.json({ supply: await setMaterialSupply(req.scope, req.params.id, req.params.rawMaterialId, req.validatedBody) })
}
