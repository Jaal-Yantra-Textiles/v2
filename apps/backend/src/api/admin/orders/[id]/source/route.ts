import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { readOrderSource, recordOrderReference } from "../../../../../lib/order-source"

/**
 * #2732 — where an order came from.
 *
 * GET  /admin/orders/:id/source → { source, recorded } — read only; an order
 *      placed before this existed shows what it WOULD be, recorded:false
 * POST /admin/orders/:id/source { name, note? } → records who referred the
 *      buyer (a person or business we know); `via` becomes "reference".
 *
 * Records only — no fee changes here.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { source, recorded } = await readOrderSource(req.scope, req.params.id)
  res.json({ source, recorded })
}

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const body = ((req as any).validatedBody || req.body || {}) as { name?: string; note?: string }
  const source = await recordOrderReference(req.scope, {
    order_id: req.params.id,
    name: body.name,
    note: body.note,
    actor: req.auth_context?.actor_id ?? null,
  })
  res.json({ source })
}
