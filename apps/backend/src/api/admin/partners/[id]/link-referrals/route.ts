import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { createReferral, listReferrals } from "../../../../../lib/jyt-link-referrals"
import { requirePartner } from "../../../../../lib/require-partner"
import type { AdminLinkReferralCreateBody } from "./validators"

/** GET /admin/partners/:id/link-referrals — #3062: the JYT referral codes of a dedicated store, with the sales each marked. */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partnerId = String(req.params.id)
  await requirePartner(req.scope, partnerId)
  res.json(await listReferrals(req.scope, partnerId))
}

/**
 * POST /admin/partners/:id/link-referrals — a new code. A buyer who arrives at
 * the store with `?ref=<code>` is counted as brought by JYT. One row: a plain call.
 */
export const POST = async (req: AuthenticatedMedusaRequest<AdminLinkReferralCreateBody>, res: MedusaResponse) => {
  const partnerId = String(req.params.id)
  await requirePartner(req.scope, partnerId)
  const referral = await createReferral(req.scope, partnerId, {
    label: (req.validatedBody as AdminLinkReferralCreateBody).label,
    by: req.auth_context?.actor_id ?? null,
  })
  res.json({ referral })
}
