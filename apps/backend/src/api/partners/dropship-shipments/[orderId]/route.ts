import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { loadSupplierShipments } from "../../../../lib/dropship-supplier"
import { isLinkMakerOrderId, loadLinkMakerShipments } from "../../../../lib/jyt-link-maker-shipments"

/** GET /partners/dropship-shipments/:orderId — one order, supplier's view. 404 when not theirs. */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Not signed in as a partner")
  // #3062: an `lmo_` id is an order from a seller on a dedicated instance.
  const load = isLinkMakerOrderId(req.params.orderId) ? loadLinkMakerShipments : loadSupplierShipments
  const [shipment] = await load(req.scope, partnerId, { orderId: req.params.orderId })
  if (!shipment) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Shipment not found")
  res.json({ shipment })
}
