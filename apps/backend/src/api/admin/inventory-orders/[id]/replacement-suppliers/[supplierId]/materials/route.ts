/**
 * @route GET /admin/inventory-orders/:id/replacement-suppliers/:supplierId/materials — what that supplier stocks, for a replacement (#2732 S1c)
 * @scope admin
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listSupplierMaterials } from "../../../../../../partners/purchases/lib/suppliers"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  res.json({ materials: await listSupplierMaterials(req.scope, req.params.supplierId) })
}
