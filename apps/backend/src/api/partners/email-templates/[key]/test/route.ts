import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import {
  assertPartnerEmailAccess,
  partnerAdminEmail,
  sendPartnerTestEmail,
} from "../../../../../lib/partner-email-templates/manage"
import { requirePartner } from "../../helpers"
import type { PreviewPartnerEmailTemplate } from "../../validators"

/**
 * POST /partners/email-templates/:key/test — send the email, with sample data,
 * to the signed-in admin's own address. There is no "to": it can't go anywhere else.
 */
export const POST = async (req: AuthenticatedMedusaRequest<PreviewPartnerEmailTemplate>, res: MedusaResponse) => {
  const partner = await requirePartner(req)
  assertPartnerEmailAccess(partner.id, req.params.key)
  const to = await partnerAdminEmail(req.scope, partner, req.auth_context?.auth_identity_id)
  res.json(await sendPartnerTestEmail(req.scope, partner.id, req.params.key, to, req.validatedBody))
}
