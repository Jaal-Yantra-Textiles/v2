import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { restoreShell } from "../../../../../../../lib/storefront-shell-store"
import { getPartnerWebsite } from "../../../../helpers"
import { sendShellFailure, shellAuthor, versionView } from "../../../respond"
import type { RestoreShellBody } from "../../../validators"

/**
 * POST /partners/storefront/shell/versions/:version/restore
 *
 * Undo by copying: a NEW draft version holding the document of an older one.
 * History is never rewritten and the live shop does not change until publish.
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<RestoreShellBody>,
  res: MedusaResponse
) => {
  const { website } = await getPartnerWebsite(req.auth_context, req.scope)
  const result = await restoreShell(req.scope, website, {
    target: Number(req.params.version),
    based_on: req.validatedBody.based_on,
    author: shellAuthor(req),
  })
  if (!result.ok) return sendShellFailure(res, result)
  res.json({
    saved: true,
    latest_version: result.version.version,
    published_version: website.published_shell_version ?? 1,
    draft: versionView(result.version, website.published_shell_version ?? 1),
  })
}
