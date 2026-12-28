import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listSellerRemainders, markJytBrought } from "../../../../../../lib/jyt-link-seller-payouts"
import { requirePartner } from "../../../../../../lib/require-partner"
import type { AdminLinkJytBroughtBody } from "../validators"

/**
 * POST /admin/partners/:id/link-payments/mark — #3062: staff say which sales
 * JYT brought to this seller's store (`jyt_brought: true`), or take the mark
 * back. A marked sale pays commission on top of the gateway fee. Not once it
 * is paid on. A mark is one flag per row and safe to repeat: a plain call.
 */
export const POST = async (req: AuthenticatedMedusaRequest<AdminLinkJytBroughtBody>, res: MedusaResponse) => {
  const partnerId = String(req.params.id)
  await requirePartner(req.scope, partnerId)
  const out = await markJytBrought(req.scope, partnerId, req.validatedBody as AdminLinkJytBroughtBody)
  res.json({ ...out, ...(await listSellerRemainders(req.scope, partnerId)) })
}
