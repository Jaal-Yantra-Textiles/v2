import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { getShellVersion } from "../../../../../../lib/storefront-shell-store"
import { getPartnerWebsite } from "../../../helpers"
import { versionView } from "../../respond"

/**
 * GET /partners/storefront/shell/versions/:version
 * One version of the calling partner's store, with its document.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { website } = await getPartnerWebsite(req.auth_context, req.scope)
  const number = Number(req.params.version)
  const version = Number.isInteger(number) ? await getShellVersion(req.scope, website, number) : null
  if (!version) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `This store has no version ${req.params.version}`)
  }
  res.json({ version: versionView(version, website.published_shell_version) })
}
