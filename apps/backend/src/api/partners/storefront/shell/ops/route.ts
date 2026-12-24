import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { applyShellOps, readStoreRefs } from "../../../../../lib/storefront-shell-store"
import { getPartnerWebsite } from "../../helpers"
import { sendShellFailure, shellAuthor, versionView } from "../respond"
import type { ApplyShellOpsBody } from "../validators"

/**
 * POST /partners/storefront/shell/ops
 *
 * Apply a list of operations to the calling partner's store as ONE new draft
 * version. All of it or none of it:
 *   200  saved as a draft (or, with `preview: true`, checked and not saved)
 *   409  the store changed since `based_on` was read; nothing saved
 *   422  an operation is wrong, names something the store does not have, or
 *        takes a page address already in use; nothing saved
 *
 * Never touches the live shop: only publish does.
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<ApplyShellOpsBody>,
  res: MedusaResponse
) => {
  const { partner, website } = await getPartnerWebsite(req.auth_context, req.scope)
  const body = req.validatedBody
  const refs = await readStoreRefs(req.scope, partner.id)

  const result = await applyShellOps(req.scope, website, {
    based_on: body.based_on,
    ops: body.ops,
    note: body.note,
    preview: body.preview === true,
    author: shellAuthor(req),
    known: refs.known,
  })
  if (!result.ok) return sendShellFailure(res, result)

  res.json({
    saved: !result.preview,
    preview: result.preview,
    /** Pass this as `based_on` with the next change (unchanged after a preview). */
    latest_version: result.preview ? body.based_on : result.version.version,
    published_version: website.published_shell_version ?? 1,
    changed_ids: result.changed_ids,
    brand_changed: result.brand_changed,
    draft: versionView(result.version, website.published_shell_version ?? 1),
  })
}
