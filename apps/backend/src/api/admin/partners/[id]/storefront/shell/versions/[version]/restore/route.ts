import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { restoreShell } from "../../../../../../../../../lib/storefront-shell-store"
import { sendShellFailure, versionView } from "../../../../../../../../partners/storefront/shell/respond"
import { adminPartnerWebsite } from "../../../helpers"
import type { AdminRestoreShellBody } from "../../../validators"

/**
 * POST /admin/partners/:id/storefront/shell/versions/:version/restore
 * Undo by copying an older version into a NEW draft, recorded as `admin`.
 * The live shop does not change until publish.
 */
export const POST = async (req: MedusaRequest<AdminRestoreShellBody>, res: MedusaResponse) => {
  const { website } = await adminPartnerWebsite(req.params.id, req.scope)
  const result = await restoreShell(req.scope, website, {
    target: Number(req.params.version),
    based_on: req.validatedBody.based_on,
    author: "admin",
  })
  if (!result.ok) return sendShellFailure(res, result)
  res.json({
    saved: true,
    latest_version: result.version.version,
    published_version: website.published_shell_version ?? 1,
    draft: versionView(result.version, website.published_shell_version ?? 1),
  })
}
