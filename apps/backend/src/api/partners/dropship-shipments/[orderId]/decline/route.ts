import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { containerMakerOrderDeps, makerSideOrders } from "../../../../../lib/jyt-link-maker-orders"
import { isLinkMakerOrderId } from "../../../../../lib/jyt-link-maker-shipments"
import { declineMakerOrderWorkflow } from "../../../../../workflows/jyt-link/maker-orders"

/**
 * POST /partners/dropship-shipments/:orderId/decline — #3062: the maker says
 * no to an order from a seller's own server (out of stock, cannot make it in
 * time). Body `{ reason }`: the seller reads it. Possible until a label is
 * booked. The order leaves the maker's list.
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Not signed in as a partner")
  if (!isLinkMakerOrderId(req.params.orderId)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This order cannot be declined here. Tell the seller, or ask JYT to move it."
    )
  }
  const reason = String((req.body as any)?.reason || "").trim()
  if (reason.length < 3) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Say why you cannot take this order. The seller reads it.")
  const [row] = await makerSideOrders(containerMakerOrderDeps(req.scope), partnerId, { id: req.params.orderId })
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Shipment not found")
  await declineMakerOrderWorkflow(req.scope).run({
    input: { order: { id: row.id, partner_id: row.partner_id }, maker_partner_id: partnerId, reason },
  })
  res.json({ declined: true, order_id: row.id })
}
