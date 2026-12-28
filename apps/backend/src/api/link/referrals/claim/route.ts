/** POST /link/referrals/claim — #3062: a store's server reports the `ref` a paid sale arrived with. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../lib/jyt-link"
import { claimReferral } from "../../../../lib/jyt-link-referrals"
import type { LinkReferralClaimBody } from "../validators"

/**
 * Marks the caller's OWN payments as brought by JYT when `ref` is an active
 * JYT code for that seller; otherwise answers `jyt_brought: false` and
 * changes nothing. One flag per row, set once and safe to repeat: a plain call.
 */
export const POST = async (req: MedusaRequest<LinkReferralClaimBody>, res: MedusaResponse) => {
  res.json(await claimReferral(req.scope, linkCaller(req).partner_id, req.validatedBody as LinkReferralClaimBody))
}
