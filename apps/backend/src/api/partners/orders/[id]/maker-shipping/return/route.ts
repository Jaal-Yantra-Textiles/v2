import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { readMakerShipping, reportMakerOrderReturn } from "../../../../../../lib/jyt-maker-fulfilment"
import { assertNotWorkOrder, validatePartnerOrderOwnership } from "../../../../helpers"

/**
 * POST /partners/orders/:id/maker-shipping/return — #3062, on a dedicated
 * instance: the buyer returned what a JYT maker shipped. Body `{ reason? }`.
 * JYT notes it and settles what the return costs; the buyer's refund is done
 * here as for any order.
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  await validatePartnerOrderOwnership(req.auth_context, req.params.id, req.scope)
  await assertNotWorkOrder(req.params.id, req.scope)
  const reason = String((req.body as any)?.reason || "").trim().slice(0, 500) || null
  await reportMakerOrderReturn(req.scope, req.params.id, reason)
  res.json({ maker_shipping: await readMakerShipping(req.scope, req.params.id) })
}
