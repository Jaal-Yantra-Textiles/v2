import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { publishShell } from "../../../../../lib/storefront-shell-store"
import { getPartnerWebsite, triggerStorefrontRevalidate } from "../../helpers"
import { sendShellFailure } from "../respond"
import type { PublishShellBody } from "../validators"

/**
 * POST /partners/storefront/shell/publish
 *
 * Make the newest version the live shop. This is the one place a shell
 * reaches `website.theme`, which is what the storefront reads. `version` must
 * be the newest version (409 otherwise).
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<PublishShellBody>,
  res: MedusaResponse
) => {
  const { website } = await getPartnerWebsite(req.auth_context, req.scope)
  const result = await publishShell(req.scope, website, { version: req.validatedBody.version })
  if (!result.ok) return sendShellFailure(res, result)

  // Stored is not the same as visible: say whether the shop was told to redraw.
  const revalidation = result.changed
    ? await triggerStorefrontRevalidate(website, { paths: ["/"] })
    : null

  res.json({
    published_version: result.version,
    changed: result.changed,
    not_drawn_yet: result.not_drawn_yet,
    revalidation,
  })
}
