import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { previewPartnerEmail } from "../../../../../lib/partner-email-templates/manage"
import { requirePartner } from "../../helpers"
import type { PreviewPartnerEmailTemplate } from "../../validators"

/**
 * POST /partners/email-templates/:key/preview — the email with sample data and
 * the shop's own `{{store.*}}`. Send unsaved text to preview it before saving.
 */
export const POST = async (req: AuthenticatedMedusaRequest<PreviewPartnerEmailTemplate>, res: MedusaResponse) => {
  const partner = await requirePartner(req)
  res.json({ preview: await previewPartnerEmail(req.scope, partner.id, req.params.key, req.validatedBody) })
}
