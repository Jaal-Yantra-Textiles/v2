import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { resetPartnerEmail } from "../../../../../lib/partner-email-templates/manage"
import { requirePartner } from "../../helpers"

/**
 * POST /partners/email-templates/:key/reset — back to the default wording.
 * Shared JYT: the partner's own wording is removed. Dedicated store: the
 * shipped wording is written back (an email the shop removed comes back on).
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await requirePartner(req)
  res.json({ email_template: await resetPartnerEmail(req.scope, partner.id, req.params.key) })
}
