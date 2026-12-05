import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { loadSupplierShipments } from "../../../lib/dropship-supplier"

/**
 * GET /partners/dropship-shipments
 *
 * #2732 "Ship for a seller": the orders this partner ships as a drop-ship
 * supplier for someone else's store. Only items, ship-to and label state —
 * never the seller's prices or the buyer's payment (see lib/dropship-supplier).
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Not signed in as a partner")
  const shipments = await loadSupplierShipments(req.scope, partnerId)
  res.json({ shipments, count: shipments.length })
}
