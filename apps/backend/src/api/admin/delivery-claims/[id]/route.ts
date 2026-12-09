import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { resolveDeliveryClaim } from "../../../../lib/delivery-claim"

/**
 * #2732 — POST /admin/delivery-claims/:id { status: accepted|declined, note }
 *
 * Records our answer to a buyer's claim. It moves NO money: a replacement,
 * credit or refund is done separately, by hand.
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const body = ((req as any).validatedBody || req.body || {}) as { status?: string; note?: string }
  const claim = await resolveDeliveryClaim(req.scope, {
    claim_id: req.params.id,
    status: body.status,
    note: body.note,
    actor: req.auth_context?.actor_id ?? null,
  })
  res.json({ delivery_claim: claim })
}
