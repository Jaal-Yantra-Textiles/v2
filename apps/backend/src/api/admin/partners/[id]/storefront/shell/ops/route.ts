import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { applyShellOps, readStoreRefs } from "../../../../../../../lib/storefront-shell-store"
import { sendShellFailure, versionView } from "../../../../../../partners/storefront/shell/respond"
import { adminPartnerWebsite } from "../helpers"
import type { AdminApplyShellOpsBody } from "../validators"

/**
 * POST /admin/partners/:id/storefront/shell/ops
 *
 * Staff twin of POST /partners/storefront/shell/ops: one list of operations
 * saved as ONE new draft version, recorded as made by `admin`. All or nothing
 * (409 stale base, 422 a wrong operation). `preview: true` saves nothing.
 * Never touches the live shop.
 */
export const POST = async (req: MedusaRequest<AdminApplyShellOpsBody>, res: MedusaResponse) => {
  const { partner, website } = await adminPartnerWebsite(req.params.id, req.scope)
  const body = req.validatedBody
  const refs = await readStoreRefs(req.scope, partner.id)

  const result = await applyShellOps(req.scope, website, {
    based_on: body.based_on,
    ops: body.ops,
    note: body.note,
    preview: body.preview === true,
    author: "admin",
    known: refs.known,
  })
  if (!result.ok) return sendShellFailure(res, result)

  res.json({
    saved: !result.preview,
    preview: result.preview,
    latest_version: result.preview ? body.based_on : result.version.version,
    published_version: website.published_shell_version ?? 1,
    changed_ids: result.changed_ids,
    brand_changed: result.brand_changed,
    draft: versionView(result.version, website.published_shell_version ?? 1),
  })
}
