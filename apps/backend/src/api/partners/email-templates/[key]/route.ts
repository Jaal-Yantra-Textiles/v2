import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { getPartnerEmail, savePartnerEmail } from "../../../../lib/partner-email-templates/manage"
import { requirePartner } from "../helpers"
import type { UpdatePartnerEmailTemplate } from "../validators"

/** GET /partners/email-templates/:key — the wording, the default and the variables. */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await requirePartner(req)
  res.json({ email_template: await getPartnerEmail(req.scope, partner.id, req.params.key) })
}

/** POST /partners/email-templates/:key — save the partner's own subject and body. */
export const POST = async (req: AuthenticatedMedusaRequest<UpdatePartnerEmailTemplate>, res: MedusaResponse) => {
  const partner = await requirePartner(req)
  res.json({ email_template: await savePartnerEmail(req.scope, partner.id, req.params.key, req.validatedBody) })
}
