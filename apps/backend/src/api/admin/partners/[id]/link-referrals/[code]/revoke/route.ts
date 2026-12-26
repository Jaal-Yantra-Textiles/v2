import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { revokeReferral } from "../../../../../../../lib/jyt-link-referrals"
import { requirePartner } from "../../../../../../../lib/require-partner"

/** POST /admin/partners/:id/link-referrals/:code/revoke — #3062: the code stops counting for new sales. */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partnerId = String(req.params.id)
  await requirePartner(req.scope, partnerId)
  const referral = await revokeReferral(req.scope, partnerId, {
    code: String(req.params.code),
    by: req.auth_context?.actor_id ?? null,
  })
  res.json({ referral })
}
