/**
 * POST /admin/transit-losses/:id/choose — staff record the producer's choice
 * for them (founder, 2026-12-28): the producer said so on a call or message.
 *   { choice: "credit" } | { choice: "replacement", maker_partner_id? }
 * Same rules as the producer's own: once per loss, JYT pays either way.
 * The handler parses its own body.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework"

import { chooseTransitLossRemedy, parseChooseBody } from "../../../../../lib/transit-loss-remedy"

export const POST = async (req: AuthenticatedMedusaRequest & { params: { id: string } }, res: MedusaResponse) => {
  const body = parseChooseBody(req.body)
  const out = await chooseTransitLossRemedy(req.scope, req.params.id, {
    choice: body.choice,
    maker_partner_id: body.maker_partner_id ?? null,
    partner_id: null,
    actor_id: (req as any).auth_context?.actor_id ?? null,
  })
  res.json(out)
}
