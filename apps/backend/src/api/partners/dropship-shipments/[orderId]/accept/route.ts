import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { acceptSupplierShipment, loadSupplierShipments } from "../../../../../lib/dropship-supplier"
import { lockSupplierPayBestEffort } from "../../../../../lib/dropship-supplier-pay"
import { containerMakerOrderDeps, acceptMakerOrder } from "../../../../../lib/jyt-link-maker-orders"
import { isLinkMakerOrderId, loadLinkMakerShipments } from "../../../../../lib/jyt-link-maker-shipments"
import { syncStoreFeeLedger } from "../../../../../lib/seller-store-settlement"

/**
 * POST /partners/dropship-shipments/:orderId/accept — the supplier confirms
 * they will pack this drop-ship order (#2732). An acknowledgement the seller
 * can see; it moves no stock and books nothing.
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Not signed in as a partner")
  if (isLinkMakerOrderId(req.params.orderId)) {
    // #3062 — an order from a dedicated instance. One row changes and nothing
    // needs undoing, so a plain call; the pay was fixed by the agreement.
    await acceptMakerOrder(containerMakerOrderDeps(req.scope), partnerId, req.params.orderId)
    const [after] = await loadLinkMakerShipments(req.scope, partnerId, { orderId: req.params.orderId })
    if (!after) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Shipment not found")
    res.json({ shipment: after, supplier_pay: { amount: after.pay.amount, currency: "inr" } })
    return
  }
  const [shipment] = await loadSupplierShipments(req.scope, partnerId, { orderId: req.params.orderId })
  if (!shipment) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Shipment not found")
  if (!shipment.can_accept && shipment.status === "new") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, shipment.blocked_reason || "This order cannot be accepted.")
  }
  await acceptSupplierShipment(req.scope, partnerId, shipment)
  // #2732 — the supplier's pay is fixed when they take the order on.
  const pay = await lockSupplierPayBestEffort(req.scope, partnerId, shipment)
  // The fee ledger follows: 15% on the seller's cut now the maker's pay is fixed.
  await syncStoreFeeLedger(req.scope, shipment.order_id)
  const [after] = await loadSupplierShipments(req.scope, partnerId, { orderId: req.params.orderId })
  res.json({ shipment: after ?? shipment, supplier_pay: pay ? { amount: pay.total, currency: "inr" } : null })
}
