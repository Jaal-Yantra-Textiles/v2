/**
 * POST /partners/transit-losses/:id/choose — the producer chooses how a loss
 * makes them whole, once (founder, 2026-12-28). JYT pays either way.
 *   { choice: "credit" }                                 off your next production bill
 *   { choice: "replacement", maker_partner_id? }         a new job for the lost pieces
 * A loss that is not yours reads as missing (404). The handler parses its own body.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { chooseTransitLossRemedy, parseChooseBody } from "../../../../../lib/transit-loss-remedy"

export const POST = async (req: AuthenticatedMedusaRequest & { params: { id: string } }, res: MedusaResponse) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner authentication required")
  const body = parseChooseBody(req.body)
  const out = await chooseTransitLossRemedy(req.scope, req.params.id, {
    choice: body.choice,
    maker_partner_id: body.maker_partner_id ?? null,
    partner_id: partnerId,
    actor_id: `partner:${partnerId}`,
  })
  res.json(out)
}
