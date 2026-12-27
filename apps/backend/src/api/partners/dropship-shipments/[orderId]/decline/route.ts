import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { declineDropship } from "../../../../../lib/dropship-maker-actions"

/**
 * POST /partners/dropship-shipments/:orderId/decline — the maker says no to an
 * order (out of stock, cannot make it in time). Body `{ reason }`: the seller
 * reads it. Possible until a label is booked. The order leaves the maker's list.
 *
 * #3062 for orders from a seller's own server; #3096 gap 3 for shared-store
 * orders (the order goes back to the seller, nothing is refunded on its own).
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Not signed in as a partner")
  const out = await declineDropship(req.scope, partnerId, req.params.orderId, String((req.body as any)?.reason || ""))
  res.json({ declined: true, order_id: out.order_id })
}
