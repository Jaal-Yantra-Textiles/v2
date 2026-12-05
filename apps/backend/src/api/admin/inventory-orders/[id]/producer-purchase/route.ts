/**
 * @route GET /admin/inventory-orders/:id/producer-purchase — a producer's purchase as the quality-check screen needs it: checks, replacement chain, bill, and which actions are open (#2732 S1c)
 * @scope admin
 *
 * `is_producer_purchase: false` for an order we buy ourselves — the screen hides.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { readProducerPurchase } from "../../../../../workflows/inventory_orders/producer-purchase-view"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const purchase = await readProducerPurchase(req.scope, req.params.id)
  if (!purchase) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Inventory order ${req.params.id} not found`)
  res.json({ purchase })
}
