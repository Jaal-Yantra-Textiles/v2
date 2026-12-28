import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { getShellVersion } from "../../../../../../../../lib/storefront-shell-store"
import { versionView } from "../../../../../../../partners/storefront/shell/respond"
import { adminPartnerWebsite } from "../../helpers"

/**
 * GET /admin/partners/:id/storefront/shell/versions/:version
 * One version of the partner's store, with its document.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const { website } = await adminPartnerWebsite(req.params.id, req.scope)
  const number = Number(req.params.version)
  const version = Number.isInteger(number) ? await getShellVersion(req.scope, website, number) : null
  if (!version) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `This store has no version ${req.params.version}`)
  }
  res.json({ version: versionView(version, website.published_shell_version) })
}
