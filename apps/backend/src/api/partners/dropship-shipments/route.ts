import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { loadSupplierShipments } from "../../../lib/dropship-supplier"
import { loadLinkMakerShipments } from "../../../lib/jyt-link-maker-shipments"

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
  // #3062: orders from sellers on a dedicated instance sit in the same list (`source: "link"`).
  const [onJyt, fromInstances] = await Promise.all([
    loadSupplierShipments(req.scope, partnerId),
    loadLinkMakerShipments(req.scope, partnerId),
  ])
  const shipments = [...onJyt, ...fromInstances].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  )
  res.json({ shipments, count: shipments.length })
}
