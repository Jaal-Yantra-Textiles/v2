/**
 * @route GET /admin/inventory-orders/:id/replacement-suppliers — who could supply a replacement for a failed producer purchase (#2732 S1c)
 * @scope admin
 *
 * Active partners with a warehouse, minus the producer and every supplier whose
 * goods already failed for this purchase (the replacement refuses those too).
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { listSupplierPartners } from "../../../../partners/purchases/lib/suppliers"
import { loadReplacementChain } from "../../../../../workflows/inventory_orders/producer-purchase-remedy"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const chain = await loadReplacementChain(req.scope, req.params.id)
  const order = chain[0]
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Inventory order ${req.params.id} not found`)
  const exclude = [order.buyer_partner_id, ...chain.map((o: any) => o.supplier_partner_id)].filter(Boolean)
  res.json({ suppliers: await listSupplierPartners(req.scope, exclude) })
}
