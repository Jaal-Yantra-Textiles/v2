/**
 * #2732 — the buyer reports a problem within 7 days of delivery.
 *
 * GET  /store/orders/:id/delivery-claims → { window, claims } for the order page
 * POST /store/orders/:id/delivery-claims  multipart: kind, description, email,
 *      photos[] (1–5 images) → records the claim and alerts us
 *
 * No login, like the public order page: the order id is the capability, and
 * the POST also needs the email the order was placed with. Nothing here moves
 * money (see lib/delivery-claim.ts).
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { fileDeliveryClaim, getClaimsForBuyer } from "../../../../../lib/delivery-claim"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  res.json(await getClaimsForBuyer(req.scope, req.params.id))
}

export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const body = (req.body || {}) as Record<string, unknown>
  const claim = await fileDeliveryClaim(req.scope, {
    order_id: req.params.id,
    kind: body.kind,
    description: body.description,
    email: body.email,
    files: ((req as any).files || []) as any[],
  })
  res.status(201).json({
    delivery_claim: { id: claim.id, kind: claim.kind, status: claim.status, created_at: claim.created_at },
  })
}
