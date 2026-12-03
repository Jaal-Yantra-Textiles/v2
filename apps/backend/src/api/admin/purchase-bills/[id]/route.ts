/**
 * @route GET /admin/purchase-bills/:id — a producer's bill: payments, credits, refunds, what is still owed either way (#2732 S1c-b)
 * @scope admin
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { readPurchaseBill } from "../../../partners/purchase-bills/lib/read-bill"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const bill = await readPurchaseBill(req.scope, null, req.params.id)
  if (!bill) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Bill ${req.params.id} not found`)
  res.json({ bill })
}
