import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { readMakerShipping, syncMakerOrder } from "../../../../../lib/jyt-maker-fulfilment"
import { assertNotWorkOrder, validatePartnerOrderOwnership } from "../../../helpers"

/**
 * #3062 — on a dedicated instance: how the JYT maker's part of this order is
 * going.
 *
 * GET  → what was last heard: sent or not, waiting for balance, pay the maker,
 *        the parcel's carrier and waybill.
 * POST → check now (send it if JYT never got it, else read its progress).
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  await validatePartnerOrderOwnership(req.auth_context, req.params.id, req.scope)
  res.json({ maker_shipping: await readMakerShipping(req.scope, req.params.id) })
}

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  await validatePartnerOrderOwnership(req.auth_context, req.params.id, req.scope)
  // A work order is never a buyer's order: nothing of it goes to a maker over the link.
  await assertNotWorkOrder(req.params.id, req.scope)
  await syncMakerOrder(req.scope, req.params.id)
  res.json({ maker_shipping: await readMakerShipping(req.scope, req.params.id) })
}
