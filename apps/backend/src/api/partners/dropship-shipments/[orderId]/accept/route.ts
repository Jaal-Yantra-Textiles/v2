import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { acceptDropship } from "../../../../../lib/dropship-maker-actions"

/**
 * POST /partners/dropship-shipments/:orderId/accept — the supplier confirms
 * they will pack this drop-ship order (#2732). An acknowledgement the seller
 * can see; it moves no stock and books nothing. The same code runs when the
 * maker taps "Accept" on the WhatsApp message (`lib/dropship-maker-actions`).
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Not signed in as a partner")
  res.json(await acceptDropship(req.scope, partnerId, req.params.orderId))
}
