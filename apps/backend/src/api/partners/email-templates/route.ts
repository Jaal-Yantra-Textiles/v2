import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listPartnerEmails } from "../../../lib/partner-email-templates/manage"
import { requirePartner } from "./helpers"

/**
 * GET /partners/email-templates — Settings → Emails: the emails the partner's
 * shop sends, each "default" or "customised" ("off" on a dedicated store that
 * removed one). Same route on shared JYT and on a dedicated store.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await requirePartner(req)
  const email_templates = await listPartnerEmails(req.scope, partner.id)
  res.json({ email_templates, count: email_templates.length })
}
