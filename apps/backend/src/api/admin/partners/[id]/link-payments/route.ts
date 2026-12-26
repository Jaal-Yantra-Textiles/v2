import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listSellerRemainders } from "../../../../../lib/jyt-link-seller-payouts"
import { requirePartner } from "../../../../../lib/require-partner"

/**
 * GET /admin/partners/:id/link-payments — #3062: buyer payments JYT's own
 * PayU account collected for this seller's dedicated instance, and what of
 * each is still the seller's to receive. `?include_all=true` also lists the
 * ones already paid on or with nothing owed.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  await requirePartner(req.scope, String(req.params.id))
  res.json(await listSellerRemainders(req.scope, String(req.params.id), { includeAll: req.query.include_all === "true" }))
}
