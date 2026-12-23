import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listShellVersions } from "../../../../../lib/storefront-shell-store"
import { getPartnerWebsite } from "../../helpers"
import { pageOf } from "../respond"

/**
 * GET /partners/storefront/shell/versions
 * The store's history, newest first, without the documents.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { website } = await getPartnerWebsite(req.auth_context, req.scope)
  const { limit, offset } = pageOf(req, 20, 100)
  const { versions, count } = await listShellVersions(req.scope, website, { limit, offset })
  res.json({ versions, count, limit, offset, published_version: website.published_shell_version ?? null })
}
