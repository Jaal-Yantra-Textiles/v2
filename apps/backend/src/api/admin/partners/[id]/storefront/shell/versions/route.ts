import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listShellVersions } from "../../../../../../../lib/storefront-shell-store"
import { pageOf } from "../../../../../../partners/storefront/shell/respond"
import { adminPartnerWebsite } from "../helpers"

/**
 * GET /admin/partners/:id/storefront/shell/versions
 * The store's history, newest first, without the documents.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const { website } = await adminPartnerWebsite(req.params.id, req.scope)
  const { limit, offset } = pageOf(req as any, 20, 100)
  const { versions, count } = await listShellVersions(req.scope, website, { limit, offset })
  res.json({ versions, count, limit, offset, published_version: website.published_shell_version ?? null })
}
