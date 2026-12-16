import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { apexAllowCandidates } from "./apex-candidates"

/**
 * GET /web/storefront/apex-allowed?domain=<bare domain>
 *
 * The `ask` endpoint for the bare-domain redirector box (`jyt-apex`,
 * 161.33.87.30, #2636). Caddy asks before it issues a Let's Encrypt
 * certificate on demand; 200 = issue, anything else = refuse. So a partner's
 * bare domain needs no SSH: connecting it on the partner (custom_domain) or
 * its website (website_domain) is enough.
 *
 * Strict on purpose: only an exact connected domain (bare or its www twin)
 * counts. No handle or subdomain fallback, or anyone pointing a domain at the
 * box could make us issue certificates for it.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const candidates = apexAllowCandidates((req.query.domain as string) || "")
  if (!candidates) {
    res.status(404).json({ allowed: false })
    return
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data: partners } = await query.graph({
    entity: "partners",
    fields: ["id"],
    filters: { custom_domain: candidates },
    pagination: { take: 1 },
  } as any)
  if (partners?.length) {
    res.status(200).json({ allowed: true })
    return
  }

  const { data: aliases } = await query.graph({
    entity: "website_domain",
    fields: ["id"],
    filters: { domain: candidates },
    pagination: { take: 1 },
  } as any)
  if (aliases?.length) {
    res.status(200).json({ allowed: true })
    return
  }

  res.status(404).json({ allowed: false })
}
